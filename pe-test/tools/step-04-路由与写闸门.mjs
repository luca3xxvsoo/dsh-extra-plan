// reviewer pwsh 写动词拦截（工具目录判定）验证：
// ①纯函数断言（catalogHasWriteTools / isReadOnlyChildByCatalog）
// ②预设静态断言（agent.cordis.yml 三行子代理 deny 清单）
// ③真实监听器拦截行为（mock ctx 走插件 apply 注册的 assemble/pre-execute）
// ④回归（主会话路由闸门、planner 拦截、anchored 引导收窄）
import { pathToFileURL, fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import { runInNewContext } from 'node:vm'
import { readFileSync, writeFileSync, existsSync, readdirSync, rmSync, mkdirSync } from 'node:fs'
import { makeFixtureDir } from '../_shared/workspace-paths.mjs'
import { createPathContext } from '../../lib/path-policy.js'
import { profileFacts } from '../../lib/host/paths.js'
// S4 降耦合：探查预算上限唯一来源（生成值）；上限断言一律由 DEFAULT_EXPLORE_BUDGET 派生，不内嵌固定数值。
import { DEFAULT_EXPLORE_BUDGET } from '../../lib/preset-defaults.generated.js'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { host: true })

const output = createOutput({ argv: process.argv.slice(2) })
const ROUTE_INSTALL_ROOT = process.env.DSH_INSTALL_ROOT
async function stopRoute(state, detail, status) {
  const stream = status === 0 ? process.stdout : process.stderr
  await new Promise((resolve) => stream.write(state + '  ' + JSON.stringify(detail) + '\n', resolve))
  process.exit(status)
}
if (ROUTE_INSTALL_ROOT === undefined || ROUTE_INSTALL_ROOT === '') {
  await stopRoute('NOT-RUN', { scope: 'ROUTE-INIT', reason: '缺少显式 DSH_INSTALL_ROOT' }, 0)
}
const ROUTE_FIXTURE = makeFixtureDir({ label: 'route-gate' })
const makeTmpDir = (label) => { const dir = join(ROUTE_FIXTURE.home, 'tmp', String(label).replace(/[^A-Za-z0-9_-]+/g, '-')); mkdirSync(dir, { recursive: true }); return dir }
const PLUGIN_PATH = fileURLToPath(new URL('../../index.js', import.meta.url))
const AGENT_RUNTIME_PATH = fileURLToPath(new URL('../../lib/agent-runtime.js', import.meta.url))
const SHELL_MUTATION_PATH = fileURLToPath(new URL('../../lib/shell-mutation.js', import.meta.url))
// 注：gate-decisions/usage-ledger/runtime-lifecycle 的路径锚点由生产模块定义，测试侧不做源码文本匹配。
import { registerHostDeps } from '../_shared/host-deps.mjs'
// 宿主契约：planner 身份判据是会话 header.agentPreset（插件 isPlannerChild 读该值）。
const PLANNER_PRESET = 'extra-plan-planner'
import { createOutput } from '../_shared/test-output.mjs'

// 使用显式只读安装前缀；插件装载期数据读取只接触空夹具。
const isolatedEnv = { DSH_HOME: ROUTE_FIXTURE.home, DSH_EXTRA_PLAN_CONFIG_PATH: undefined, TEMP: ROUTE_FIXTURE.temp, TMP: ROUTE_FIXTURE.temp, TMPDIR: ROUTE_FIXTURE.temp }
const previousRouteEnv = Object.fromEntries(Object.keys(isolatedEnv).map((name) => [name, process.env[name]]))
const applyRouteEnv = (snapshot) => {
  for (const [name, value] of Object.entries(snapshot)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
}
let cleanupStarted = false
function restoreIsolatedEnv() {
  if (cleanupStarted) return
  cleanupStarted = true
  applyRouteEnv(previousRouteEnv)
  rmSync(ROUTE_FIXTURE.root, { recursive: true, force: true })
}
process.once('exit', () => {
  try { restoreIsolatedEnv() } catch (error) {
    output.error('FAIL  ROUTE-CLEANUP: ' + String(error?.message ?? error))
    process.exitCode = 1
  }
})
async function routeInit(stage, action, state = 'INCOMPLETE') {
  try { return await action() } catch (error) {
    let cleanupError
    try { restoreIsolatedEnv() } catch (cause) { cleanupError = String(cause?.message ?? cause) }
    await stopRoute(state, { scope: 'ROUTE-INIT', stage, reason: String(error?.message ?? error), code: error?.code, cleanupError }, 1)
  }
}
await routeInit('environment', () => applyRouteEnv(isolatedEnv))
await routeInit('host-deps', () => registerHostDeps())
const DSH_PACKAGE_MANIFEST = await routeInit('install-anchor', () => {
  const installed = join(ROUTE_INSTALL_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
  return existsSync(installed) ? installed : join(ROUTE_INSTALL_ROOT, 'package.json')
})
const yaml = await routeInit('yaml-dependency', async () => {
  const module = await import('js-yaml')
  const api = module.default ?? module
  if (typeof api.loadAll !== 'function' || typeof api.Type !== 'function' || typeof api.JSON_SCHEMA?.extend !== 'function') throw new Error('js-yaml API 不完整')
  return api
})
const presetFile = fileURLToPath(new URL('../../assets/presets/extra-plan/agent.cordis.yml', import.meta.url))
function validatePresetRows(list, location = '首文档') {
  if (!Array.isArray(list)) throw new TypeError(location + '应为数组，实际为 ' + (list === null ? 'null' : typeof list))
  for (const [index, row] of list.entries()) {
    const rowPath = location + '[' + index + ']'
    if (row === null || typeof row !== 'object' || Array.isArray(row)) throw new TypeError(rowPath + ' 应为行对象')
    if (row.group === true) validatePresetRows(row.config, rowPath + '.config')
  }
}
const { rows, schema, presetText } = await routeInit('yaml-document', () => {
  const jsExpr = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', resolve: () => true, construct: (data) => data })
  const schema = yaml.JSON_SCHEMA.extend(jsExpr)
  const presetText = readFileSync(presetFile, 'utf8')
  const [first] = yaml.loadAll(presetText, { schema })
  validatePresetRows(first)
  if (first.length === 0) throw new TypeError('首文档行数组不能为空')
  const mainConfig = flatten(first).find((row) => row.id === 'extra-plan')?.config
  if (mainConfig === null || typeof mainConfig !== 'object' || Array.isArray(mainConfig)) throw new TypeError('extra-plan 行 config 应为对象')
  return { rows: first, schema, presetText }
}, 'FAIL')
const { createModelRouting, resolveAgentRouteSources, PLANNER_BLOCKED_REASON, NON_PLANNER_BLOCKED_REASON } = await routeInit('model-routing', () => import('../../lib/model-routing.js'), 'FAIL')
const plugin = await routeInit('plugin', () => import(pathToFileURL(PLUGIN_PATH).href), 'FAIL')
const agentRuntimeModule = await routeInit('agent-runtime', () => import(pathToFileURL(AGENT_RUNTIME_PATH).href), 'FAIL')
const shellMutationModule = await routeInit('shell-mutation', () => import(pathToFileURL(SHELL_MUTATION_PATH).href), 'FAIL')
import { createSdkTextCache, sdkSchemasFingerprint, sdkTextCacheEntryMatches } from '../../lib/sdk-text-cache.js'
import { toolSdkSchemasOf } from '../../lib/assembly-presentation.js'
import { createGateRuntime } from '../../lib/gate-words.js'
const { createLiveConfig } = await import('../../lib/live-config.js')
import { CREATIVE_SKILL_NAMES as CREATIVE_SKILL_NAMES_FOR_TEST } from '../../lib/assembly-presentation.js'
const routeAssemblyPresentation = await routeInit('assembly-presentation', () => import('../../lib/assembly-presentation.js'), 'FAIL')
const { SETTING_DEFINITIONS: SETTING_DEFINITIONS_E, SETTING_GROUPS: SETTING_GROUPS_E, SETTINGS_ROW_ID: SETTINGS_ROW_ID_E, SETTINGS_ROW_NAME: SETTINGS_ROW_NAME_E, EXTRA_PLAN_SETTING_DEFINITIONS: EXTRA_PLAN_SETTING_DEFINITIONS_E } = await import('../../lib/preset-settings.js')
const { ASSET_DEFINITION_FILE: ASSET_DEFINITION_FILE_E, roleDefinitionOf } = await import('../../lib/preset-sync.js')
// 说明：不 import lib/settings.js——它顶层 import '@deepseek-ai/schemastery'，解析环境依赖宿主副本
// （本机 npm 全局 dsh 与 profiles/web 的 profile 内副本都可能提供该依赖）；
// 故 Config 的 volatile/默认值契约改用源码文本静态核对（机械可核对），不依赖本机 schemastery 版本。
import { readFileSync as readFileSyncE } from 'node:fs'
const decisions = plugin.decisions
const { catalogHasWriteTools, isReadOnlyChildByCatalog, routeDenyReason, runCodeCatchGateReason, runCodeGroupDenyReason, probeDisposalWarning, runCodeSiteCount, isRunCodeSubCall, CORDIS_PRESENTATION_TOOLS, projectAssemblyForPresentation, renderFilteredToolsSdk, projectSkillCatalogDecision, isBootstrapPhase, filterBootstrapContextDecision, dedupeProjectedContextDecision, shellMutationReason, deriveFlowState } = decisions

// ── F 段（HP 首轮）tool:read 文案（变量②）判据 ─────────────────────────
// S4 降耦合：内置兜底文案 / 预设示例 / 宿主原文的三份副本不再落在测试里——文案正文契约统一由下方
// hintReadOk 结构化判据表达；HOST_READ_FIXTURE 只是「宿主直通段」的哨兵串（非宿主原文抄本），
// 用于区分 F/PTC 的借槽覆盖产物与 N/P/B、L 段的直通文本。
const HOST_READ_FIXTURE = 'Use the read tool — host passthrough fixture sentinel (not plugin output).'
// 变量②文案的判据：工具名、调用形态与 file_path 必填；参数默认值与返回形状由宿主 read 契约单独核对。
// 0.4 官方 renderer 的每个工具小节以行首 tools.<name>: (args: ... 或 tools["exotic-name"]: (args: ... 声明绑定。
function sdkBindingNamesOf(text) {
  if (typeof text !== 'string' || text === '') return []
  return [...text.matchAll(/^(?:tools\.([A-Za-z_$][A-Za-z0-9_$]*)|tools\[("(?:[^"\\]|\\.)*")\]): \(args: /gm)]
    .map((match) => match[1] ?? JSON.parse(match[2]))
}
function hintReadOk(text) {
  return typeof text === 'string'
    && text.includes('tools.read') && text.includes('file_path')
    && text.includes('run_code')
    && text.trim() !== ''
    && sdkBindingNamesOf(text).length === 0
    && !text.includes('interface ToolArgsMap') && !text.includes('declare const tools') && !text.includes('Use the read tool')
    && !text.includes('return await') && !text.includes('console.')
}

let pass = 0
let fail = 0
function check(name, got, expected) {
  const okResult = JSON.stringify(got) === JSON.stringify(expected)
  if (okResult) { pass += 1 } else { fail += 1 }
  output.assertion(okResult, name, expected, got)
}
function checkTrue(name, got) {
  const okResult = got === true
  if (okResult) { pass += 1 } else { fail += 1 }
  output.assertion(okResult, name, true, got)
}

// G5 任务11：同一 createAgentRuntime 实例分别验证 root→child 与 child→root，
// 两次顺序各自共享自己的 runtime，避免跨实例缓存把顺序差异遮掉。
const roleAgent = (id, child) => ({ session: { header: { id, agentPreset: PLANNER_PRESET, ...(child ? { origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1' } : {}) }, snapshotEvents: () => [] } })
const roleRoot = roleAgent('g5-root', false)
const roleChild = roleAgent('g5-child', true)
const roleRuntimeRootFirst = agentRuntimeModule.createAgentRuntime({ warn: () => {} })
const roleRuntimeChildFirst = agentRuntimeModule.createAgentRuntime({ warn: () => {} })
check('G5 角色缓存 root→child 同实例分别为 false/true', [roleRuntimeRootFirst.isPlannerChild(roleRoot, []), roleRuntimeRootFirst.isPlannerChild(roleChild, [])], [false, true])
check('G5 角色缓存 child→root 同实例分别为 true/false', [roleRuntimeChildFirst.isPlannerChild(roleChild, []), roleRuntimeChildFirst.isPlannerChild(roleRoot, [])], [true, false])
const g5ShellExec = (command) => ({ arguments: { command } })
for (const word of ['If', 'IF', 'TRY', 'Foreach']) checkTrue('G5 PowerShell 大小写块关键字 ' + word + ' 识别写命令', shellMutationModule.pwshMutationMatches(g5ShellExec(word + ' { Remove-Item x }')))
checkTrue('G5 PowerShell 小写块关键字维持识别', shellMutationModule.pwshMutationMatches(g5ShellExec('if { remove-item x }')))
check('G5 PowerShell 只读命令不误拦', shellMutationModule.pwshMutationMatches(g5ShellExec('IF { Get-Item x }')), false)
check('G5 PowerShell 参数位写词不误拦', shellMutationModule.pwshMutationMatches(g5ShellExec('IF { Write-Output Remove-Item }')), false)
check('G5 bash 大写 If 不新增关键字', shellMutationModule.bashMutationMatches(g5ShellExec('IF { rm x }')), false)
checkTrue('G5 bash 小写 if 保持原识别', shellMutationModule.bashMutationMatches(g5ShellExec('if { rm x }')))
check('G5 03-11 PowerShell 转义的普通输出符号不判写', shellMutationModule.pwshMutationMatches(g5ShellExec('Write-Output ' + String.fromCharCode(96) + '> display')), false)
check('G5 03-07 Bash 行注释文字不参与写判定', shellMutationModule.bashMutationMatches(g5ShellExec('printf report # > output.txt')), false)
checkTrue('G5 03-07 Bash 实际重定向仍判写', shellMutationModule.bashMutationMatches(g5ShellExec('printf report > output.txt')))
check('G5 03-05 PowerShell 多行只读块与单行同判定', ['if ($true) { Get-Item report.txt }', 'if ($true) {\n Get-Item report.txt\n}'].map(text => shellMutationModule.pwshMutationMatches(g5ShellExec(text))), [false, false])
check('G5 03-06 Bash 与 PowerShell 各自识别普通内层只读文本', [shellMutationModule.bashMutationMatches(g5ShellExec("bash -c 'printf report'")), shellMutationModule.pwshMutationMatches(g5ShellExec('pwsh -Command Get-Item report.txt'))], [false, false])
check('G5 03-06 没有可审查内层文本时不标为只读', shellMutationModule.bashMutationEvidence(g5ShellExec('bash'))?.rule, 'SHELL_UNCERTAIN')
for (const verb of ['Move-Item', 'Copy-Item', 'Remove-Item']) checkTrue('G5 常见 PowerShell 文件动作仍判写 ' + verb, shellMutationModule.pwshMutationMatches(g5ShellExec(verb + ' report.txt')))
for (const verb of ['mv', 'cp', 'rm']) checkTrue('G5 常见 Bash 文件动作仍判写 ' + verb, shellMutationModule.bashMutationMatches(g5ShellExec(verb + ' report.txt')))


// ── ① 纯函数断言（[任务5]） ────────────────────────────────────────────
check('G1 catalogHasWriteTools 只读目录 → false', catalogHasWriteTools(['read', 'pwsh']), false)
check('G2 catalogHasWriteTools 含 write → true', catalogHasWriteTools(['read', 'write']), true)
check('G3 catalogHasWriteTools 含 edit → true', catalogHasWriteTools(['read', 'edit']), true)
check('G4 catalogHasWriteTools 元素缺 name → false', catalogHasWriteTools([{ name: 'read' }]), false)
check('G5 catalogHasWriteTools([]) → false', catalogHasWriteTools([]), false)
check('G6 catalogHasWriteTools(undefined) → false', catalogHasWriteTools(undefined), false)
check('G7 isReadOnlyChildByCatalog 只读目录 → true', isReadOnlyChildByCatalog(['read', 'pwsh']), true)
check('G8 isReadOnlyChildByCatalog 含 write → false', isReadOnlyChildByCatalog(['write', 'read']), false)
check('G9 isReadOnlyChildByCatalog 含 edit → false', isReadOnlyChildByCatalog(['edit']), false)
check('G10 isReadOnlyChildByCatalog([]) → false', isReadOnlyChildByCatalog([]), false)

// ── ①c context-gate 纯决策契约（来源精确、冻结输入、去重签名） ─────────
const gateMessage = (kind, extra = {}) => ({ id: kind + '-id', role: 'user', source: { kind, ...extra }, content: [{ type: 'text', text: kind }] })
const gateCatalog = (entries) => gateMessage('skill-catalog', { entries })
const gateInstructions = (text, extra = {}, role = 'user', id = 'agent-instructions-id') => ({ id, role, source: { kind: 'agent-instructions', ...extra }, content: [{ type: 'text', text }] })
const gateDecision = { kind: 'enter', messages: [gateMessage('agent-instructions'), gateCatalog([{ name: 'skill-a', description: 'A' }]), gateMessage('user-message'), gateMessage('skill-invocation'), gateMessage('runtime-context')] }
const gatedDecision = filterBootstrapContextDecision(gateDecision, true)
checkTrue('CG1 gated 仅精确 agent-instructions/skill-catalog 整条过滤且保留其它顺序', gatedDecision.messages.map((message) => message.source.kind).join('|') === 'user-message|skill-invocation|runtime-context' && gatedDecision !== gateDecision)
checkTrue('CG2 非gated透传原对象、reject/非数组也透传', filterBootstrapContextDecision(gateDecision, false) === gateDecision && filterBootstrapContextDecision({ kind: 'reject', messages: gateDecision.messages }, true).kind === 'reject' && filterBootstrapContextDecision({ kind: 'enter', messages: 'bad' }, true).messages === 'bad')
const frozenGateDecision = Object.freeze({ kind: 'enter', messages: Object.freeze([Object.freeze(gateMessage('agent-instructions')), Object.freeze(gateMessage('user-message'))]) })
checkTrue('CG3 冻结decision可过滤且不改变未命中消息身份', (() => { const out = filterBootstrapContextDecision(frozenGateDecision, true); return out.messages.length === 1 && out.messages[0] === frozenGateDecision.messages[1] })())
const catalogA = gateCatalog([{ name: 'skill-a', description: 'A' }])
const catalogB = gateCatalog([{ name: 'skill-b', description: 'B' }])
const instructionA = gateInstructions('A', { seq: 1, source: 'dynamic-a' }, 'user', 'instruction-a')
const instructionAChangedMetadata = gateInstructions('A', { seq: 99, source: 'dynamic-b', id: 'source-b' }, 'assistant', 'instruction-b')
const instructionB = gateInstructions('B', { seq: 100 }, 'assistant', 'instruction-c')
const sameBaseline = dedupeProjectedContextDecision({ kind: 'enter', messages: [instructionAChangedMetadata, catalogA] }, [instructionA, catalogA])
checkTrue('CG4 agent-instructions 与 catalog 同 baseline 去重且动态 id/seq/role/source 不参与身份', sameBaseline.messages.length === 0)
const changedBatch = dedupeProjectedContextDecision({ kind: 'enter', messages: [instructionB, instructionB, catalogB, catalogB] }, [instructionA, catalogA])
checkTrue('CG5 agent-instructions/catalog 变化保留且批内同签名只留一次', changedBatch.messages.length === 2 && changedBatch.messages[0] === instructionB && changedBatch.messages[1] === catalogB)
const emptyCatalog = gateCatalog([])
const emptyDedupe = dedupeProjectedContextDecision({ kind: 'enter', messages: [emptyCatalog] }, [emptyCatalog])
checkTrue('CG6 空entries是合法签名且重复时删除', emptyDedupe.messages.length === 0)
const malformedInstruction = { id: 'bad', role: 'user', source: { kind: 'agent-instructions' }, content: 'bad' }
checkTrue('CG7 坏content不作agent-instructions基准且原消息保留', dedupeProjectedContextDecision({ kind: 'enter', messages: [malformedInstruction] }, [malformedInstruction]).messages.length === 1)
const reappeared = dedupeProjectedContextDecision({ kind: 'enter', messages: [instructionA, instructionA] }, [catalogA])
checkTrue('CG8 从surface移除后重现保留首条并抑制批内重复', reappeared.messages.length === 1 && reappeared.messages[0] === instructionA)
const foreignMessage = gateMessage('foreign', { entries: [{ name: 'skill-a', description: 'A' }] })
const foreignDecision = { kind: 'enter', messages: [foreignMessage] }
checkTrue('CG9 未知source即使带entries也保持原对象与消息身份', dedupeProjectedContextDecision(foreignDecision, [foreignMessage]) === foreignDecision && foreignDecision.messages[0] === foreignMessage)
const frozenDedupeDecision = Object.freeze({ kind: 'enter', messages: Object.freeze([Object.freeze(instructionA)]) })
const frozenDedupe = dedupeProjectedContextDecision(frozenDedupeDecision, [instructionA])
checkTrue('CG10 冻结输入可去重且不改写原数组', frozenDedupe.messages.length === 0 && frozenDedupeDecision.messages.length === 1)
// ── ①b 模型路由父配置/严格探针边界（[任务5]） ───────────────────────
{
  const parentThrow = { session: { header: { id: 'parent-throw' }, requestHeader: () => { throw new Error('header failure') } } }
  const child = { session: { header: { id: 'child-throw', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-throw' } } }
  const unavailable = resolveAgentRouteSources(child, { get: () => parentThrow })
  checkTrue('MR2 父 requestHeader 抛错 → route sources 保守不可用且不抛', unavailable.available === false && unavailable.complete === false && unavailable.direct === null && unavailable.source === null)

  const parent = { session: { header: { id: 'parent-route' }, requestHeader: () => ({ config: { provider: 'parent-provider', model: 'parent-model', maxTokens: 512, reasoningEffort: 'low' } }) } }
  const agents = { get: (id) => id === 'parent-route' ? parent : undefined }
  const planner = { session: { header: { id: 'planner-route', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-route', agentPreset: PLANNER_PRESET } } }
  const state = { listProviders: 0, listModels: [], prepare: [], finish: [] }
  let releaseLower
  const lower = new Promise((resolve) => { releaseLower = resolve })
  const llm = {
    listProviders: () => { state.listProviders += 1; return Promise.resolve([{ id: 'p1', name: 'zeta' }, { id: 'p1', name: 'duplicate' }, { id: 'p2', name: 'alpha' }]) },
    listModels: (provider) => { state.listModels.push(provider); return Promise.resolve([{ id: 'target' }]) },
    prepareCall: async (config) => {
      state.prepare.push(config.provider)
      return { config, stream: async function* () {
        if (config.provider === 'p1') await lower
        state.finish.push(config.provider)
        yield { type: 'finish', reason: { kind: 'stop' } }
      } }
    },
  }
  const routing = createModelRouting({ getPlannerModel: () => 'target', getOtherAgentModel: () => 'target', getCrossProviderPlannerModel: () => true, getLlm: () => llm, getAgents: () => agents, getDiagPath: () => makeTmpDir('route-diag.jsonl') })
  const chosen = await routing.resolvePlannerEntry(planner)
  const finishedAtSelection = state.finish.join('|')
  releaseLower()
  await new Promise((resolve) => setImmediate(resolve))
  checkTrue('MR3 提供商去重、按优先级启动，胜者不等待低位探针', state.listProviders === 1 && state.listModels.join('|') === 'p2|p1' && chosen.provider === 'p2' && state.prepare.join('|') === 'p2|p1' && finishedAtSelection === 'p2' && state.finish.join('|') === 'p2|p1')

  const effortConfigs = []
  const effortStreams = []
  const effortRouting = createModelRouting({ getPlannerModel: () => 'TARGET', getOtherAgentModel: () => 'TARGET', getCrossProviderPlannerModel: () => true,
    getAgents: () => agents, getDiagPath: () => undefined, getLlm: () => ({
      listProviders: async () => [{ id: 'p-target' }],
      listModels: async () => [{ id: 'target' }],
      prepareCall: async (config) => {
        effortConfigs.push(config)
        if (config.reasoningEffort === 'xhigh') throw Object.assign(new Error('unsupported effort'), { code: 'UNSUPPORTED_REASONING_EFFORT' })
        return { config, stream: async function* (request) { effortStreams.push(request); yield { type: 'finish', reason: { kind: 'stop' } } } }
      },
    }) })
  const effortChild = (id) => ({ session: { header: { ...planner.session.header, id } } })
  const plannerFallback = await effortRouting.resolvePlannerEntry(effortChild('effort-fallback'), undefined, 'xhigh').catch(() => undefined)
  const defaultCandidate = await effortRouting.resolveOtherAgentEntry(effortChild('effort-default'), undefined, false)
  check('MR 目标不支持实际档位则完整继承主路由和主档位', [plannerFallback?.provider ?? null, plannerFallback?.model ?? null, plannerFallback?.reasoningEffort ?? null, defaultCandidate.provider], ['parent-provider', 'parent-model', 'low', 'p-target'])
  check('MR 唯一变体验证实际档位，缺省省略，探针仍限额 1 且不探测主回退', effortConfigs.map(c => [c.provider, c.model, c.maxTokens, c.reasoningEffort ?? null, Object.hasOwn(c, 'reasoningEffort')]), [
    ['p-target', 'target', 1, 'xhigh', true], ['p-target', 'target', 1, null, false],
  ])
  check('MR 不支持档位的候选在 prepare 失败，不会进入 stream', effortStreams.map(c => [c.provider, c.reasoningEffort ?? null]), [['p-target', null]])

  const matchCases = [
    { label: '原样虽在优先级最低的官方仍胜过变体', catalogs: { p1: ['match'], p2: ['Match'], 'deepseek-official': ['MATCH'] }, expect: ['deepseek-official', 'MATCH'], probes: ['deepseek-official/MATCH'] },
    { label: '原样失败后同一真实ID跨提供商不歧义，仍按名称排序', catalogs: { p1: ['match'], p2: ['match'], 'deepseek-official': ['MATCH'] }, fail: ['deepseek-official/MATCH'], expect: ['p2', 'match'], probes: ['deepseek-official/MATCH', 'p2/match', 'p1/match'] },
    { label: '原样失败后不同拼写歧义不试任何变体', catalogs: { p1: ['match'], p2: ['Match'], 'deepseek-official': ['MATCH'] }, fail: ['deepseek-official/MATCH'], expect: ['parent-provider', 'parent-model'], probes: ['deepseek-official/MATCH'] },
    { label: '原样均未列出，唯一变体仍要求完整验证', catalogs: { p1: ['match'], p2: [], 'deepseek-official': [] }, fail: ['p1/match'], expect: ['parent-provider', 'parent-model'], probes: ['p1/match'] },
  ]
  for (const spec of matchCases) {
    const matchedParent = spec.parent === undefined ? parent : {
      session: { header: { id: 'parent-route' }, requestHeader: () => ({ config: { provider: spec.parent[0], model: spec.parent[1] } }) },
    }
    const scans = []
    const probes = []
    const modelRouting = createModelRouting({ getPlannerModel: () => 'MATCH', getOtherAgentModel: () => 'MATCH', getCrossProviderPlannerModel: () => true,
      getAgents: () => ({ get: () => matchedParent }), getDiagPath: () => undefined, getLlm: () => ({
        listProviders: () => [{ id: 'p1', name: 'Zeta' }, { id: 'p2', name: 'Alpha' }, { id: 'deepseek-official', name: 'Official' }],
        listModels: (provider) => { scans.push(provider); return spec.catalogs[provider].map((id) => ({ id, name: 'MATCH' })) },
        prepareCall: async (config) => {
          const route = config.provider + '/' + config.model
          probes.push(route)
          return { config, stream: async function* () { yield { type: 'finish', reason: { kind: spec.fail?.includes(route) ? 'error' : 'stop' } } } }
        },
      }) })
    let got
    try { const entry = await modelRouting.resolvePlannerEntry(planner); got = [entry.provider, entry.model] } catch (error) { got = error.message }
    check('MR case ' + spec.label, { got, probes, scans }, { got: spec.expect, probes: spec.probes, scans: ['p2', 'p1', 'deepseek-official'] })
  }

  const cancelled = new AbortController()
  const cancelledProbes = []
  const cancelledRouting = createModelRouting({ getPlannerModel: () => 'MATCH', getOtherAgentModel: () => 'MATCH', getCrossProviderPlannerModel: () => true,
    getAgents: () => agents, getDiagPath: () => undefined, getLlm: () => ({
      listProviders: () => [{ id: 'p1' }],
      listModels: () => [{ id: 'MATCH' }, { id: 'match' }],
      prepareCall: async (config) => {
        cancelledProbes.push(config.model)
        cancelled.abort(new Error('case-route-cancel'))
        return { config, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } }
      },
    }) })
  let cancelledMessage = ''
  try { await cancelledRouting.resolvePlannerEntry(planner, cancelled.signal) } catch (error) { cancelledMessage = error.message }
  check('MR case 父取消不进入第二轮或继承探针', [cancelledMessage, cancelledProbes], ['case-route-cancel', ['MATCH']])

  const blockedRouting = createModelRouting({ getPlannerModel: () => 'target', getOtherAgentModel: () => 'target', getCrossProviderPlannerModel: () => true, getLlm: () => ({ listProviders: () => Promise.resolve([]) }), getAgents: () => ({ get: () => undefined }), getDiagPath: () => makeTmpDir('route-diag-blocked.jsonl') })
  let plannerBlocked = ''
  let childBlocked = ''
  try { await blockedRouting.resolvePlannerEntry({ session: { header: { id: 'planner-blocked', origin: 'subagent', delegationDepth: 1, parentSession: 'missing', agentPreset: PLANNER_PRESET } } }) } catch (error) { plannerBlocked = String(error.message) }
  try { await blockedRouting.resolveOtherAgentEntry({ session: { header: { id: 'child-blocked', origin: 'subagent', delegationDepth: 1, parentSession: 'missing' } } }, undefined, false) } catch (error) { childBlocked = String(error.message) }
  checkTrue('MR5 planner/non-planner strict blocked reason 分离且逐字保持', plannerBlocked === PLANNER_BLOCKED_REASON && childBlocked === NON_PLANNER_BLOCKED_REASON)

  function deferredRoute() {
    let resolve, reject
    const promise = new Promise((yes, no) => { resolve = yes; reject = no })
    return { promise, resolve, reject }
  }
  const flushRoute = () => new Promise(resolve => setImmediate(resolve))
  const makeRouting = (llm, cross = false, registry = agents, getModelProbeTimeoutSeconds) => createModelRouting({
    getModelProbeTimeoutSeconds,
    getPlannerModel: () => 'target', getOtherAgentModel: () => 'target', getCrossProviderPlannerModel: () => cross,
    getLlm: () => llm, getAgents: () => registry, getDiagPath: () => undefined,
  })
  const roles = [
    ['planner', (r, a, s) => r.resolvePlannerEntry(a, s), 'parent-model'],
    ['ordinary', (r, a, s) => r.resolveOtherAgentEntry(a, s, false), 'parent-model'],
    ['reviewer', (r, a, s) => r.resolveReviewerEntry(a, s), 'parent-model'],
  ]
  const { getEventListeners } = await import('node:events')
  const usualSetTimeout = globalThis.setTimeout
  const usualClearTimeout = globalThis.clearTimeout
  for (const [role, resolveRoute, expected, seconds] of [...roles, ...roles.map(role => [...role, 7])]) {
    const timeoutMs = (seconds ?? 3) * 1000
    const directory = deferredRoute()
    const timers = new Map()
    const delays = []
    const args = []
    const signal = new AbortController().signal
    let observed
    try {
      globalThis.setTimeout = (fn, ms, ...rest) => {
        if (ms !== timeoutMs) return usualSetTimeout(fn, ms, ...rest)
        const token = {}
        timers.set(token, () => fn(...rest))
        delays.push(ms)
        return token
      }
      globalThis.clearTimeout = token => timers.has(token) ? timers.delete(token) : usualClearTimeout(token)
      const r = makeRouting({ listModels: (...values) => { args.push(values); return directory.promise } }, false, agents, seconds === undefined ? undefined : () => seconds)
      const done = resolveRoute(r, { session: planner.session }, signal).then(entry => { observed = entry; return entry })
      await flushRoute()
      for (const fire of timers.values()) fire()
      await flushRoute()
      const beforeRelease = observed
      if (beforeRelease) directory.reject(new Error('late directory rejection'))
      else directory.resolve([{ id: 'unmatched' }])
      const entry = await done
      await flushRoute()
      const listeners = getEventListeners(signal, 'abort').length
      console.log('MARKER MR11 deadline ' + JSON.stringify({ role, delays, args, beforeRelease, model: entry.model, timers: timers.size, listeners }))
      checkTrue('MR11 04-01 ' + role + ' 限时 ' + timeoutMs + 'ms 到期走既有回退且清除等待', beforeRelease === entry && entry.model === expected && entry.provider === 'parent-provider' && entry.maxTokens === 512 && isDeepStrictEqual(delays, [timeoutMs]) && timers.size === 0 && listeners === 0 && isDeepStrictEqual(args, [['parent-provider']]))
    } finally {
      directory.resolve([])
      globalThis.setTimeout = usualSetTimeout
      globalThis.clearTimeout = usualClearTimeout
    }
  }

  for (const [role, resolveRoute] of roles.slice(0, 2)) {
    for (const cross of [false, true]) {
      const wait = deferredRoute()
      let calls = 0
      const service = cross ? {
        listProviders: () => ++calls === 1 ? wait.promise : [{ id: 'parent-provider' }],
        listModels: () => [{ id: 'target' }],
        prepareCall: async config => ({ config, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } }),
      } : { listModels: () => ++calls === 1 ? wait.promise : [{ id: 'target' }], resolveCallConfig: async config => config }
      const r = makeRouting(service, cross)
      const child = { session: planner.session }
      const owner = new AbortController()
      const follower = new AbortController()
      const pre = new AbortController()
      const reason = new Error('route cancellation ' + role + ' ' + cross)
      const call = (agent, signal) => Promise.resolve().then(() => resolveRoute(r, agent, signal)).catch(error => error)
      const first = call(child, owner.signal)
      await flushRoute()
      const shared = call(child, follower.signal)
      await flushRoute()
      follower.abort(reason)
      await flushRoute()
      owner.abort(reason)
      const retry = call(child, new AbortController().signal)
      await flushRoute()
      wait.resolve([])
      const [cancelledOwner, cancelledFollower, entry] = await Promise.all([first, shared, retry])
      pre.abort(reason)
      const hotPre = await call(child, pre.signal)
      const coldPre = await call({ session: planner.session }, pre.signal)
      const settled = await call(child)
      console.log('MARKER MR12 retry ' + JSON.stringify({ role, cross, calls, owner: cancelledOwner === reason, follower: cancelledFollower === reason, model: entry.model }))
      checkTrue('MR12 04-02 ' + role + ' cross=' + cross + ' 同实例取消重试', cancelledOwner === reason && cancelledFollower === reason && hotPre === reason && coldPre === reason && entry.model === 'target' && settled === entry && calls === 2)
    }
  }
  let blockedCalls = 0
  const noParent = makeRouting({ listProviders: () => { blockedCalls += 1; return [] } }, true, { get: () => undefined })
  const blockedAgent = { session: planner.session }
  const denied = await noParent.resolvePlannerEntry(blockedAgent).catch(error => error)
  const deniedAgain = await noParent.resolvePlannerEntry(blockedAgent).catch(error => error)
  checkTrue('MR13 真正严格失败仍复用原错误', denied.message === PLANNER_BLOCKED_REASON && deniedAgain === denied && blockedCalls === 1)

  {
    let seconds = 4
    let reads = 0
    let newAttempt = false
    const directoryStarted = []
    const prepared = []
    const providers = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i }))
    const directories = new Map(providers.map(p => [p.id, deferredRoute()]))
    const enumeration = deferredRoute()
    const afterFinish = deferredRoute()
    const timers = new Map()
    const samples = []
    let emittedFinish = false
    let firstAborted = false
    try {
      globalThis.setTimeout = (callback, delay, ...args) => {
        const token = {}
        samples.push(delay)
        timers.set(token, () => callback(...args))
        return token
      }
      globalThis.clearTimeout = token => timers.delete(token)
      const service = {
        listProviders: () => newAttempt ? [] : enumeration.promise,
        listModels: (id) => { directoryStarted.push(id); return directories.get(id).promise },
        prepareCall: async (config, signal) => {
          prepared.push([config.provider, config.model, config.maxTokens])
          return { config, stream: async function* () {
            if (config.model === 'target') {
              signal.addEventListener('abort', () => { firstAborted = true }, { once: true })
              emittedFinish = true
              yield { type: 'finish', reason: { kind: 'stop' } }
              await afterFinish.promise
            } else yield { type: 'finish', reason: { kind: 'stop' } }
          } }
        },
      }
      const r = makeRouting(service, true, agents, () => { reads += 1; return seconds })
      const agent = { session: planner.session }
      const pending = r.resolvePlannerEntry(agent)
      await flushRoute()
      const enumAlone = isDeepStrictEqual(samples, [4000]) && timers.size === 1 && directoryStarted.length === 0
      seconds = 7
      enumeration.resolve(providers)
      await flushRoute()
      const initialFive = timers.size === 5 && isDeepStrictEqual(directoryStarted, ['p0', 'p1', 'p2', 'p3', 'p4'])
      const firstDeadline = timers.values().next().value
      directories.get('p0').resolve([{ id: 'target' }, { id: 'TARGET' }])
      await flushRoute()
      const sharedThroughFinish = emittedFinish && timers.size === 5 && samples.length === 6 && !directoryStarted.includes('p5')
      firstDeadline?.()
      await flushRoute()
      const sixthStarted = firstAborted && directoryStarted[5] === 'p5' && samples[6] === 4000
      afterFinish.resolve()
      for (const [id, dir] of directories) if (id !== 'p0') dir.resolve([{ id: 'TARGET' }])
      const selected = await pending
      const sameAgent = await r.resolvePlannerEntry(agent)
      await flushRoute()
      const frozen = selected.model === 'TARGET' && sameAgent === selected && reads === 1 && samples.length === 12 && samples.every(n => n === 4000) && timers.size === 0 && prepared.length === 6 && prepared.every(x => x[2] === 1) && directoryStarted.length === 6
      newAttempt = true
      const next = await r.resolvePlannerEntry({ session: planner.session })
      const newValue = reads === 2 && samples.at(-1) === 7000 && timers.size === 0 && next.model === 'parent-model'
      console.log('MARKER MR15 deadline snapshot ' + JSON.stringify({ enumAlone, initialFive, sharedThroughFinish, sixthStarted, frozen, newValue, samples, reads }))
      checkTrue('MR15 枚举独立、候选全流共用、出队和第二轮冻结旧时长，新选路才变化', enumAlone && initialFive && sharedThroughFinish && sixthStarted && frozen && newValue)
    } finally {
      globalThis.setTimeout = usualSetTimeout
      globalThis.clearTimeout = usualClearTimeout
    }
  }


}

// ── ② 预设静态断言（[任务4]，读文件核对，不跑装配） ────────────────────
check('YAML 解析成功：首文档为有效行数组', Array.isArray(rows), true)

function flatten(list) {
  const out = []
  for (const r of list) {
    if (r === null || typeof r !== 'object') continue
    out.push(r)
    if (r.group === true && Array.isArray(r.config)) out.push(...flatten(r.config))
  }
  return out
}
const all = flatten(rows)

// ── 闸门词唯一真源 = 资产 YAML 的 config.gateWords ─────────────────────────
// 插件 apply 对 gateWords 做整组严格校验：缺失/非法同步抛错。故 harness 默认经
// withGateWords 合并 YAML 词表（调用方显式传 gateWords 时以调用方为准，供坏配置用例）；
// 期望文案（路由确认句等）同样由当前词表派生，测试不手写第二份词值。
const assetExtraPlanConfig = all.find((row) => row.id === 'extra-plan').config
const assetGateWords = assetExtraPlanConfig.gateWords
const gateRuntime = createGateRuntime(assetGateWords)
const ROUTE_CONFIRM_TEXT = gateRuntime.confirm.route
function withGateWords(config) { return { gateWords: assetGateWords, ...config } }
// tool-subagent 不接受 persona/toolFilter（宿主 apply 直接抛错），deny 清单由
// 角色预设的工具面承载——「不可见」等价于「角色 definition 里不挂该工具」。断言编号保留。
function checkRoleTools(roleId, mustInclude, mustExclude, label) {
  let definition
  try { definition = roleDefinitionOf(roleId) } catch (error) {
    fail += 1
    output.assertion(false, label, 'roleDefinition', error instanceof Error ? error.message : String(error))
    return
  }
  const names = definition.plugins.map((row) => row.name)
  const okResult = mustInclude.every((name) => names.includes(name)) && mustExclude.every((name) => !names.includes(name))
  if (okResult) pass += 1
  else fail += 1
  output.assertion(okResult, label, { mustInclude, mustExclude }, names)
}
// 工具面回填 5f3cc68 实际可见面（角色预设显式 tools 列表）：四角色均挂只读 fs 家族 +
// 只读 shell（pwsh/bash 按平台条件 disabled）+ tool-web（fetch:false）+ 只读 tool-cordis；
// 控制包仅保留在主预设，角色 definition 不挂；运行时 isSubagentChild 硬闸拒绝两控制工具。
const TOOL_PWSH = '@deepseek-ai/dsh-tool-pwsh'
const TOOL_BASH = '@deepseek-ai/dsh-tool-bash'
const TOOL_WEB = '@deepseek-ai/dsh-tool-web'
const TOOL_CORDIS = '@deepseek-ai/dsh-tool-cordis'
// 四角色一律不挂：控制/委派/交互类工具；list-agents 子行在 0.2.2 已并入控制包根入口，此处保留该 specifier 作为「不得出现」的防护。
const FORBIDDEN_ROLE_TOOLS_SHARED = ['@deepseek-ai/dsh-tool-subagent-control', '@deepseek-ai/dsh-tool-subagent', '@deepseek-ai/dsh-tool-subagent-control/list-agents', '@deepseek-ai/dsh-tool-ask-user', '@deepseek-ai/dsh-tool-todo']
const FORBIDDEN_ROLE_TOOLS = FORBIDDEN_ROLE_TOOLS_SHARED
checkRoleTools('extra-plan-reviewer', ['@deepseek-ai/dsh-tool-fs', '@deepseek-ai/dsh-persona', 'dsh-extra-plan', TOOL_PWSH, TOOL_BASH, TOOL_WEB, TOOL_CORDIS], FORBIDDEN_ROLE_TOOLS, 'reviewer 角色工具面：只读 fs + 只读 shell/web/cordis，无控制绑定')
checkRoleTools('extra-plan-executor', ['@deepseek-ai/dsh-tool-fs', TOOL_PWSH, TOOL_BASH, TOOL_WEB, TOOL_CORDIS], FORBIDDEN_ROLE_TOOLS, 'executor 角色工具面：可写 fs + 双 shell + web/cordis，无控制绑定')
checkRoleTools('extra-plan-planner', ['@deepseek-ai/dsh-tool-fs', '@deepseek-ai/dsh-persona', 'dsh-extra-plan', TOOL_PWSH, TOOL_BASH, TOOL_WEB, TOOL_CORDIS], FORBIDDEN_ROLE_TOOLS_SHARED, 'planner 角色工具面：只读 fs + 只读 shell/web/cordis，无控制绑定')
checkRoleTools('extra-plan-prober', ['@deepseek-ai/dsh-tool-fs', '@deepseek-ai/dsh-tool-fs-search', TOOL_PWSH, TOOL_BASH, TOOL_WEB, TOOL_CORDIS], FORBIDDEN_ROLE_TOOLS, 'prober 角色工具面：只读 fs + 只读 shell/web/cordis，无控制绑定')
for (const [rowId, toolName, presetId] of [['tool-subagent', 'subagent', 'extra-plan-executor'], ['tool-subagent-plan', 'subagent_plan', 'extra-plan-planner'], ['tool-subagent-review', 'subagent_review', 'extra-plan-reviewer'], ['tool-subagent-probe', 'subagent_probe', 'extra-plan-prober']]) {
  const row = all.find((r) => r.id === rowId)
  const config = row !== undefined && row.config !== null && typeof row.config === 'object' ? row.config : {}
  checkTrue('P0-' + toolName + ' 行恰三键 provider/toolName/agentPreset（' + presetId + '）',
    JSON.stringify(Object.keys(config).sort()) === JSON.stringify(['agentPreset', 'provider', 'toolName'])
    && config.provider === 'spawn' && config.toolName === toolName && config.agentPreset === presetId)
}
{
  const extraPlanRow = all.find((r) => r.id === 'extra-plan')
  const presetPersona = extraPlanRow !== undefined && extraPlanRow.config !== undefined ? extraPlanRow.config.bootstrapPersona : undefined
  checkTrue('P0-1 预设 bootstrapPersona 未被回退（非空字符串，不比对正文）', typeof presetPersona === 'string' && presetPersona.trim() !== '')
}

// ── ③ 真实监听器拦截行为（[任务5]，mock ctx 走插件 apply） ─────────────
// C=1 创造 skill 面不经 agentPresets.resolve('cordis') 运行期注册
// （该 resolve 只返回 {id[,broken]}，path 恒 undefined），由预设 skill-filesystem
// 行 config.bundledSkillDir 静态注册——测试侧因此不需要 agentPresets/skills mock，也不为其设断言。
function makeHarness(config = {}) {
  const listeners = {}
  const listenerOptions = new Map()
  const variables = []
  const systemPrompt = { variable: (name, provider) => { variables.push({ name, provider }); return () => {} } }
  const sandboxPolicy = {
    overrideOf: (session) => {
      if (session === undefined || session === null || typeof session.snapshotEvents !== 'function') return undefined
      let events
      try { events = session.snapshotEvents() } catch (error) { return undefined }
      if (!Array.isArray(events)) return undefined
      for (let i = events.length - 1; i >= 0; i -= 1) {
        const event = events[i]
        if (event === null || typeof event !== 'object' || event.type !== 'sandbox/mode') continue
        const data = event.data
        if (data !== null && typeof data === 'object' && typeof data.mode === 'string') return data.mode
      }
      return undefined
    },
  }
  // 根 ctx 的 tools 服务桩（0.3.0 inherited 通路的关键一环）：插件在 apply 顶层对自建 tool subset 调 tools.include
  // 收编；mock 缺 include 时 includeRegistry 恒返回 no-service，inherited 通路（subset + include + set）永不被执行
  // —— 这正是历史测试盲区。此处保存传入 registry 并返回幂等 disposer，用例可经 listeners.includedSubsets 观察该 subset。
  const includedSubsets = []
  const rootTools = {
    include: (registry) => {
      includedSubsets.push(registry)
      let active = true
      return () => {
        if (!active) return
        active = false
        const at = includedSubsets.indexOf(registry)
        if (at >= 0) includedSubsets.splice(at, 1)
      }
    },
    registrations: { getAll: () => [] },
    names: () => ({ restrictable: new Set(), known: new Set() }),
    register: () => {},
    restrict: () => () => {},
  }
  const ctx = {
    systemPrompt,
    get: (name) => {
      if (name === 'systemPrompt') return systemPrompt
      if (name === 'sandboxPolicy') return sandboxPolicy
      // 服务名换代：codeRuntime → ptcRuntime（SDK renderer 语言来源）。
      // config.ptcRuntime === null 时显式缺席（模拟 native 部署：无 ptcRuntime 服务）。
      if (name === 'ptcRuntime') return config.ptcRuntime === null ? undefined : { language: typeof config.language === 'string' ? config.language : 'typescript' }
      // 四工具治理（v0.4.0）：agents 服务 mock——缺省不注入（undefined，保持
      // createAgentRuntime/isLiveDelegation 的 agents 缺席豁免路径不破坏 child 判定）；
      // 用例经 config.agents 显式注入 registry（如 { get: (id) => ({ status: 'running' }) }）。
      if (name === 'agents') return config.agents
      if (name === 'llm') return config.llm
      // 新 agent 名称/路径解析能力只由用例显式注入；删除边界仅限最新路径
      // subagents.resolveName 适配，不改变默认缺席语义或共享安全判定。
      if (name === 'subagents') return config.subagents
      // 冷目标身份读取走 sessionQuery.observeSession 租约（lib/host/agent-identity.js 的冷路径）：
      // 只由用例显式注入 config.sessionQuery，缺省 undefined 保持既有缺席语义。
      if (name === 'sessionQuery') return config.sessionQuery
      if (name === 'profileContext') return { home: ROUTE_FIXTURE.home, installAnchor: DSH_PACKAGE_MANIFEST }
      if (name === 'dshHomePath') return (...parts) => join(ROUTE_FIXTURE.home, ...parts.map((part) => String(part)))
      // 根作用域的 tools：插件只经它调 include（收编自建 subset）。其余取数面（registrations／names）按空集桩给出。
      if (name === 'tools') return rootTools
      return undefined
    },
    on: (name, fn, options) => {
      listenerOptions.set(fn, options)
      if (listeners[name] === undefined) listeners[name] = []
      if (options !== null && typeof options === 'object' && options.prepend === true) listeners[name].unshift(fn)
      else listeners[name].push(fn)
    },
    effect: (effectFn) => effectFn(),
    // 修复（mock 契约补齐）：真实宿主 ctx 有 provide（插件 apply 顶层注册只读服务），
    // mock 缺此方法导致 apply 抛 TypeError；与 step-06 同款写法。
    provide: (name, value) => { ctx[name] = value },
  }
  plugin.apply(ctx, withGateWords(config))
  listeners.listenerOptions = listenerOptions
  listeners.variables = variables
  // 收编的 subset（用例据此按 agent 观察名字集：subset.getAll(agent) 即该 agent 被 set 过的定义）
  listeners.includedSubsets = includedSubsets
  return listeners
}
// 0.3.0：send_message 目标只认 agent 名称/路径引用，解析一律经宿主 subagents.resolveName。
// 本用例族让解析结果等于引用本身（引用即 Session ID），随后的 running 判定仍走 agents 服务。
const resolveNameAsRef = { resolveName: async (caller, ref) => ref }
const harness = makeHarness({ anchoredBootstrap: false, subagents: resolveNameAsRef })
const harnessBoot = makeHarness({ anchoredBootstrap: true })
const harnessCatchOn = makeHarness({ runcodeCatchGate: true })
// 四工具治理（v0.4.0）：agents 服务两个变体——running registry（指定 id 驻留 running）与 idle registry。
// 目标对象补 session.header.agentPreset（保留 status）：既有 running/idle 断言不变，
// 同时为执行者目标路线闸门提供非执行者预设（planner/reviewer）的驻留目标。
const harnessAgents = makeHarness({ anchoredBootstrap: false, subagents: resolveNameAsRef, agents: { get: (id) => (id === '3a7c1e5b-9d2f-4e8a-b6c4-1f0e9d8c7b6a' || id === 'session-x') ? { status: 'running', session: { header: { agentPreset: 'extra-plan-planner' } } } : undefined } })
const harnessAgentsIdle = makeHarness({ anchoredBootstrap: false, subagents: resolveNameAsRef, agents: { get: () => ({ status: 'idle', session: { header: { agentPreset: 'extra-plan-reviewer' } } }) } })

const makeRouteSession = (header, events = []) => {
  const sourceEvents = typeof events === 'function' ? events : () => (Array.isArray(events) ? events : [])
  const appendedEvents = []
  return {
    header,
    snapshotEvents: () => {
      const original = sourceEvents()
      return (Array.isArray(original) ? original : []).concat(appendedEvents)
    },
    append: (type, data) => {
      appendedEvents.push({ type, data })
    },
  }
}
const childAgent = (id, preset = 'extra-plan-executor', events = [], headerOverrides = {}) => ({
  session: makeRouteSession({
    id,
    origin: 'subagent',
    delegationDepth: 1,
    parentSession: 'parent-1',
    cwd: 'C:/work',
    agentPreset: preset,
    ...headerOverrides,
  }, events),
  options: {},
  ctx: undefined,
})
const mainAgent = {
  session: makeRouteSession({ id: 'main-1', cwd: 'C:/work' }),
  options: {},
  ctx: undefined,
}
// 修复（mock 数据补齐）：插件判定 planner 身份要求会话 events 含
// subagent/descriptor 事件且 data.mode === 'continuable'（与 step-06-线索落盘同款 DESC）。
// 缺此事件时 planner 被误判为普通执行者，R11（planner write 应 deny）与 R13（收窄）走错分支。
// subagent descriptor 的 mode 恒为 continuable，planner 身份改由会话 header.agentPreset
// 判定（插件 isPlannerChild 读 session.header.agentPreset === 'extra-plan-planner'）；
// DESC 仅保留为「确属子代理会话」的日志形状，不再承担 planner 判据。
const DESC = { type: 'subagent/descriptor', data: { mode: 'continuable' } }

const plannerAgent = {
  ...childAgent('planner-1', PLANNER_PRESET, () => [DESC]),
  options: { model: 'deepseek-v4-pro' },
}

async function runWaterfall(listeners, name, payload, terminal) {
  const chain = Array.isArray(listeners[name]) ? listeners[name] : []
  async function dispatch(index) {
    const listener = chain[index]
    if (listener === undefined) return await terminal()
    return await listener(payload, () => dispatch(index + 1))
  }
  return await dispatch(0)
}

async function assemble(listeners, agent, tools, sections = []) {
  const entry = listeners['system-prompt/assemble']
  if (entry === undefined || entry.length === 0) throw new Error('assemble 监听器未注册')
  return await entry[0](null, { agent }, async () => ({ tools, sections, contexts: [] }))
}
function preExecute(listeners, agent, name, argumentsObj, execExtras, nextSpy) {
  const entry = listeners['tools/pre-execute']
  if (entry === undefined || entry.length === 0) throw new Error('pre-execute 监听器未注册')
  const result = entry[0]({ agent, name, arguments: argumentsObj, ...(execExtras !== undefined && execExtras !== null ? execExtras : {}) }, () => {
    if (typeof nextSpy === 'function') nextSpy()
    return { kind: 'allow' }
  })
  if (result === null || result === undefined || typeof result !== 'object') throw new Error(`pre-execute 返回值非法（${name}）：${String(result)}`)
  return result
}
function emitClaimed(listeners, agent, message) {
  const entry = listeners['agent/inbox/claimed']
  if (entry === undefined || entry.length !== 1) throw new Error('agent/inbox/claimed 监听器必须恰有一个')
  return entry[0]({ agent, message, turn: 1 })
}

// 完整 agent/pre-step 链：prepend gate → 既有初始化/预算 listener → terminal；next 只能进入一次。
{
  let nextCalls = 0
  const chainHarness = makeHarness({ anchoredBootstrap: true })
  const chainDecision = { kind: 'enter', messages: [gateMessage('agent-instructions'), gateCatalog([{ name: 'skill-a', description: 'A' }]), gateMessage('user-message')] }
  const chainResult = await runWaterfall(chainHarness, 'agent/pre-step', { agent: mainAgent }, async () => { nextCalls += 1; return chainDecision })
  checkTrue('CG7 完整pre-step waterfall next恰一次且F主会话删除两类来源', nextCalls === 1 && chainResult.messages.length === 1 && chainResult.messages[0].source.kind === 'user-message')
}

// 只读目录（reviewer 类）：pwsh 写 → deny；pwsh 只读 → 放行；write/edit → deny
const reviewer = childAgent('reviewer-1', 'extra-plan-reviewer')
await assemble(harness, reviewer, [{ name: 'read' }, { name: 'glob' }, { name: 'grep' }, { name: 'pwsh' }])
// 拒句不复制文案：14 个只读角色格按各断言点的实际入参由 shellMutationReason 派生；
// H3 主会话拒因 oracle 由路线与静态依据分别构造，不调用被测入口。
const h3MainReason = (route, args) => {
  const evidence = shellMutationModule.pwshMutationEvidence({ arguments: args })
  return decisions.routeDenyReason('pwsh', { route }, gateRuntime) + '；触发依据：pwsh ' + evidence.rule + (evidence.value === '' ? '' : ' 命中 ' + evidence.value)
}
const H3_REASONS = Object.freeze({
  reviewerPwshNewItem: shellMutationReason('reviewer', { name: 'pwsh', arguments: { command: 'New-Item x.txt' } }),
  reviewerPwshSetContent: shellMutationReason('reviewer', { name: 'pwsh', arguments: { command: 'Set-Content a.txt x' } }),
  reviewerPwshCmdDel: shellMutationReason('reviewer', { name: 'pwsh', arguments: { command: 'cmd /c del x.txt' } }),
  reviewerPwshRemoveItem: shellMutationReason('reviewer', { name: 'pwsh', arguments: { command: 'Remove-Item x' } }),
  reviewerBashRedirect: shellMutationReason('reviewer', { name: 'bash', arguments: { command: 'echo hi > f.txt' } }),
  plannerPwshNewItem: shellMutationReason('planner', { name: 'pwsh', arguments: { command: 'New-Item x.txt' } }),
  plannerPwshRemoveItem: shellMutationReason('planner', { name: 'pwsh', arguments: { command: 'cmd /c "Remove-Item x.txt"' } }),
  plannerPwshRedirect: shellMutationReason('planner', { name: 'pwsh', arguments: { command: 'Write-Output x > out.txt' } }),
  probePwshRedirect: shellMutationReason('probe', { name: 'pwsh', arguments: { command: 'Write-Output x > out.txt' } }),
  reviewerPwshRedirect: shellMutationReason('reviewer', { name: 'pwsh', arguments: { command: 'Write-Output x > out.txt' } }),
  plannerBashRm: shellMutationReason('planner', { name: 'bash', arguments: { command: 'rm -rf x' } }),
  probePwshSetContent: shellMutationReason('probe', { name: 'pwsh', arguments: { command: 'Set-Content a.txt x' } }),
  probeBashRm: shellMutationReason('probe', { name: 'bash', arguments: { command: 'rm -rf x' } }),
  probeBashMkdir: shellMutationReason('probe', { name: 'bash', arguments: { command: 'mkdir d' } }),
  mainNonePwshNewItem: h3MainReason('none', { command: 'New-Item x.txt' }),
  mainNonePwshCmdDel: h3MainReason('none', { command: 'cmd.exe /C "del x.txt"' }),
  mainNonePwshRedirect: h3MainReason('none', { command: 'Write-Output x > out.txt' }),
  mainPlanPwshRedirect: h3MainReason('plan', { command: 'Write-Output x > out.txt' }),
  mainExecutorPwshRedirect: h3MainReason('executor', { command: 'Write-Output x > out.txt' }),
})
const H3_EVIDENCE_CASES = [
  ['pwsh New-Item', () => shellMutationModule.pwshMutationEvidence({ arguments: { command: 'New-Item x.txt' } }), { rule: 'PWSH_BARE_WORDS', value: 'New-Item' }],
  ['pwsh Set-Content', () => shellMutationModule.pwshMutationEvidence({ arguments: { command: 'Set-Content x.txt x' } }), { rule: 'PWSH_BARE_WORDS', value: 'Set-Content' }],
  ['pwsh Remove-Item', () => shellMutationModule.pwshMutationEvidence({ arguments: { command: 'Remove-Item x.txt' } }), { rule: 'PWSH_BARE_WORDS', value: 'Remove-Item' }],
  ['pwsh nested shell', () => shellMutationModule.pwshMutationEvidence({ arguments: { command: 'pwsh -Command "Remove-Item x.txt"' } }), { rule: 'PWSH_BARE_WORDS', value: 'Remove-Item' }],
  ['bash rm', () => shellMutationModule.bashMutationEvidence({ arguments: { command: 'rm -rf x' } }), { rule: 'BASH_BARE_WORDS', value: 'rm' }],
  ['quoted parameter', () => shellMutationModule.pwshMutationEvidence({ arguments: { command: 'echo "Remove-Item"' } }), null],
  ['depth boundary', () => shellMutationModule.mutationTextEvidence('New-Item x', shellMutationModule.PWSH_MUTATION, shellMutationModule.PWSH_BARE_WORDS, 4), null],
  ['nested depth boundary reports uncertainty', () => shellMutationModule.mutationTextEvidence('pwsh -Command "New-Item x"', shellMutationModule.PWSH_MUTATION, shellMutationModule.PWSH_BARE_WORDS, 3), { rule: 'SHELL_UNCERTAIN', value: '' }],
  ['nested depth allowed', () => shellMutationModule.mutationTextEvidence('pwsh -Command "New-Item x"', shellMutationModule.PWSH_MUTATION, shellMutationModule.PWSH_BARE_WORDS, 2), { rule: 'PWSH_BARE_WORDS', value: 'New-Item' }],
]
for (const [label, getEvidence, expected] of H3_EVIDENCE_CASES) check('H3 ' + label + ' evidence 独立完整期望', getEvidence(), expected)

// ── H3Q：bash引号、命令分隔、内层shell、$()与重定向双形状矩阵 ─────────
const H3Q_COMMAND_CASES = [
  ['Q01', 'echo "x; then rm"', null],
  ['Q02', "echo 'rm'", null],
  ['Q03', 'echo "a && rm"', null],
  ['Q04', "echo \"$(printf '%s' rm)\"", null],
  ['Q05', 'rm x', { rule: 'BASH_BARE_WORDS', value: 'rm' }],
  ['Q06', 'echo ok; rm x', { rule: 'BASH_BARE_WORDS', value: 'rm' }],
  ['Q07', "bash -c 'rm x'", { rule: 'BASH_BARE_WORDS', value: 'rm' }],
  ['Q08', 'echo "$(rm x)"', { rule: 'BASH_BARE_WORDS', value: 'rm' }],
  ['Q09', 'printf ok && rm x', { rule: 'BASH_BARE_WORDS', value: 'rm' }],
  ['Q10', 'echo ok > out.txt', { rule: 'BASH_MUTATION', value: '' }],
]
const h3qHarness = makeHarness({ anchoredBootstrap: false })
const h3qAgent = {
  session: {
    header: { id: 'h3q-reviewer-1', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', cwd: ROUTE_FIXTURE.home, agentPreset: 'extra-plan-reviewer' },
    snapshotEvents: () => [],
    append: () => {},
  },
  options: {},
  ctx: undefined,
}
await assemble(h3qHarness, h3qAgent, [{ name: 'read' }, { name: 'bash' }])
// 纯语法用例默认只跑一次；JSON 入参在一放一拒的集成代表中额外验证。
for (const [label, command, expected] of H3Q_COMMAND_CASES) {
  check('H3Q ' + label + ' bashMutationEvidence', shellMutationModule.bashMutationEvidence({ arguments: { command } }), expected)
  if (label !== 'Q01' && label !== 'Q08') continue
  const args = { command }
  for (const [shape, argumentsValue] of [['object', args], ['JSON', JSON.stringify(args)]]) {
    let nextCalls = 0
    const result = preExecute(h3qHarness, h3qAgent, 'bash', argumentsValue, undefined, () => { nextCalls += 1 })
    checkTrue('H3Q ' + label + '/' + shape + ' isolated preExecute', expected === null
      ? result.kind === 'allow' && nextCalls === 1
      : result.kind === 'deny' && nextCalls === 0 && String(result.reason).includes(expected.rule) && String(result.reason).includes(expected.value))
  }
}
let r = preExecute(harness, reviewer, 'pwsh', { command: 'New-Item x.txt' })
checkTrue('R1 reviewer pwsh New-Item → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.reviewerPwshNewItem)
checkTrue('R2 reviewer pwsh deny 文案含只读限定', r.kind === 'deny' && String(r.reason).includes('pwsh 仅限只读探查命令，禁止创建/修改/删除文件'))
r = preExecute(harness, reviewer, 'pwsh', { command: 'Set-Content a.txt x' })
checkTrue('R3 reviewer pwsh Set-Content → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.reviewerPwshSetContent)
r = preExecute(harness, reviewer, 'pwsh', { command: 'cmd /c del x.txt' })
checkTrue('R3a reviewer pwsh cmd /c 写命令 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.reviewerPwshCmdDel)
r = preExecute(harness, reviewer, 'pwsh', { command: 'CMD.EXE /C "del x.txt"' })
checkTrue('R3b reviewer pwsh CMD.EXE /C 引号写命令 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.reviewerPwshCmdDel)
r = preExecute(harness, reviewer, 'pwsh', { command: 'cmd.exe /C "dir"' })
checkTrue('R3c reviewer pwsh cmd.exe /C dir 只读 → allow', r.kind === 'allow')
r = preExecute(harness, reviewer, 'pwsh', { command: 'Get-ChildItem' })
checkTrue('R4 reviewer pwsh Get-ChildItem → 放行', r.kind === 'allow')
r = preExecute(harness, reviewer, 'pwsh', { command: '$i > 4' })
checkTrue('R4a reviewer pwsh 裸 > 数字重定向 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === shellMutationReason('reviewer', { name: 'pwsh', arguments: { command: '$i > 4' } }))
r = preExecute(harness, reviewer, 'pwsh', { command: '$a >= 5' })
checkTrue('R4b reviewer pwsh >= 重定向 → deny + H3 完整依据（回归锁定）', r.kind === 'deny' && String(r.reason) === shellMutationReason('reviewer', { name: 'pwsh', arguments: { command: '$a >= 5' } }))
r = preExecute(harness, reviewer, 'write', {})
checkTrue('R5 reviewer write → deny', r.kind === 'deny' && String(r.reason).includes('验收复核者只读'))
r = preExecute(harness, reviewer, 'edit', {})
checkTrue('R6 reviewer edit → deny', r.kind === 'deny' && String(r.reason).includes('验收复核者只读'))

// 执行者目录（含 write/edit）：缓存未命中 → 放行（现状不变）
const executor = childAgent('executor-1')
await assemble(harness, executor, [{ name: 'read' }, { name: 'write' }, { name: 'edit' }, { name: 'pwsh' }])
r = preExecute(harness, executor, 'pwsh', { command: 'New-Item x.txt' })
checkTrue('R7 executor pwsh New-Item → 放行（现状不变）', r.kind === 'allow')

// 缓存未装配（目录尚未记录）→ 放行（fail-open，不误伤）
const fresh = childAgent('fresh-1')
r = preExecute(harness, fresh, 'write', {})
checkTrue('R8 缓存未命中（未装配）→ 放行 fail-open', r.kind === 'allow')

// ── ④ 回归 ────────────────────────────────────────────────────────────
// 主会话路由未确认：write/pwsh 写拦截不变（bootstrapOn=false 下同样生效）
r = preExecute(harness, mainAgent, 'write', {})
checkTrue('R9 主会话路由未确认 write → deny（回归）', r.kind === 'deny' && String(r.reason).includes('路由未确认'))
r = preExecute(harness, mainAgent, 'pwsh', { command: 'New-Item x.txt' })
checkTrue('R10 主会话路由未确认 pwsh 写 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.mainNonePwshNewItem)
r = preExecute(harness, mainAgent, 'pwsh', { command: 'cmd.exe /C "del x.txt"' })
checkTrue('R10a 主会话路由未确认 cmd.exe /C 写 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.mainNonePwshCmdDel)

// planner 分支拦截照旧（write deny 文案含「规划子代理只读」）
r = preExecute(harness, plannerAgent, 'write', {})
checkTrue('R11 planner write → deny（回归）', r.kind === 'deny' && String(r.reason).includes('规划子代理只读'))
r = preExecute(harness, plannerAgent, 'pwsh', { command: 'cmd /c "Remove-Item x.txt"' })
checkTrue('R11a planner pwsh cmd /c 引号写 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.plannerPwshRemoveItem)

// bootstrapOn=true：主会话/规划子代理首轮目录收窄为 shell+read；executor 不引导
const bootMain = await assemble(harnessBoot, mainAgent, [{ name: 'read' }, { name: 'pwsh' }, { name: 'write' }, { name: 'glob' }])
check('R12 bootstrapOn=true 主会话首轮收窄为 shell+read', Array.isArray(bootMain.tools) ? bootMain.tools.map((t) => t.name).sort() : null, ['pwsh', 'read'])
const bootPlanner = await assemble(harnessBoot, plannerAgent, [{ name: 'read' }, { name: 'pwsh' }, { name: 'write' }])
check('R13 bootstrapOn=true planner 首轮收窄为 shell+read', Array.isArray(bootPlanner.tools) ? bootPlanner.tools.map((t) => t.name).sort() : null, ['pwsh', 'read'])
const bootExecutor = await assemble(harnessBoot, executor, [{ name: 'read' }, { name: 'pwsh' }, { name: 'write' }])
check('R14 bootstrapOn=true executor 不引导（目录原样）', Array.isArray(bootExecutor.tools) ? bootExecutor.tools.map((t) => t.name).sort() : null, ['pwsh', 'read', 'write'])

// ── R15-R18：引导期收窄改走 ctx.tools.restrict 的行为断言（0.2.2-rc.1 BUG-1 v3 固化：R16 折叠跳过 + R16b 非折叠调用） ──
// 真实宿主 Session 具备 append；路线 A：无 append 的静态契约/工具面夹具不 arm。
async function fireAgentCreatedForArm(listeners, agent) {
  const created = listeners['agent/created']
  if (!Array.isArray(created) || created.length === 0) throw new Error('agent/created 监听器未注册')
  for (const listener of created) await listener({ agent, source: 'delegation' })
}

{
  const routeParent = { session: { header: { id: 'parent-1' }, requestHeader: () => ({ config: { provider: 'parent-provider', model: 'parent-model', maxTokens: 512 } }) } }
  const registry = { get: (id) => id === 'parent-1' ? routeParent : undefined }
  let release
  const firstList = new Promise(resolve => { release = resolve })
  let calls = 0
  const selected = []
  const routeHarness = makeHarness({ anchoredBootstrap: false, crossProviderPlannerModel: false, plannerModel: 'target', otherAgentModel: 'target', agents: registry,
    llm: { listModels: () => ++calls === 1 ? firstList : [{ id: 'target' }], resolveCallConfig: async config => config },
  })
  const dispatch = async (h, agent, source, signal) => {
    for (const listener of h['agent/created']) await listener({ agent, source, signal })
  }
  const requestRoute = { provider: 'parent-provider', model: 'target' }
  const request = (h, agent) => h['agent/request'][0]({ agent }, () => requestRoute)
  const agent = childAgent('mr14-startup', PLANNER_PRESET)
  agent.model = { select: value => selected.push(value) }
  const controller = new AbortController()
  const reason = new Error('mr14 cancelled startup')
  const first = dispatch(routeHarness, agent, 'startup', controller.signal).catch(error => error)
  await new Promise(resolve => setImmediate(resolve))
  controller.abort(reason)
  const retry = dispatch(routeHarness, agent, 'startup', new AbortController().signal)
  await new Promise(resolve => setImmediate(resolve))
  release([{ id: 'TARGET' }])
  const firstError = await first
  await retry
  const resolved = await request(routeHarness, agent).catch(error => error)
  await dispatch(routeHarness, agent, 'startup')
  for (const source of ['resume', 'clear', 'compact']) await dispatch(routeHarness, agent, source)
  console.log('MARKER MR14 startup retry ' + JSON.stringify({ calls, selected, cancelled: firstError === reason, resolved }))
  checkTrue('MR14 04-02 生产启动同实例取消后仅提交第二条路由', firstError === reason && calls === 2 && selected.length === 1 && selected[0].model === 'target' && resolved.maxTokens === 512)

  const explicit = childAgent('mr14-explicit', 'nonstandard-worker')
  explicit.options = { provider: 'explicit-provider', model: 'explicit-model' }
  explicit.model = agent.model
  const beforeExplicit = calls
  const beforeSelection = selected.length
  await dispatch(routeHarness, explicit, 'startup')
  checkTrue('MR14 非标准子会话保持启动覆盖兼容', calls === beforeExplicit && selected.length === beforeSelection)
  const explicitExecutor = childAgent('mr14-explicit-executor', 'extra-plan-executor')
  explicitExecutor.options = explicit.options
  explicitExecutor.model = agent.model
  await dispatch(routeHarness, explicitExecutor, 'startup')
  checkTrue('MR14 标准执行者不绕过单提供商校验', calls === beforeExplicit + 1 && selected.length === beforeSelection + 1 && selected.at(-1).model === 'target')
  const explicitPlanner = childAgent('mr14-explicit-planner', PLANNER_PRESET)
  explicitPlanner.options = { provider: 'explicit-provider', model: 'explicit-model' }
  explicitPlanner.model = agent.model
  await dispatch(routeHarness, explicitPlanner, 'startup')
  checkTrue('MR14 标准规划者不绕过单提供商校验', calls === beforeExplicit + 2 && selected.length === beforeSelection + 2 && selected.at(-1).model === 'target')

  let strictCalls = 0
  const strictHarness = makeHarness({ anchoredBootstrap: false, crossProviderPlannerModel: true, plannerModel: 'target', llm: { listProviders: () => { strictCalls += 1; return [] } } })
  const failed = childAgent('mr14-blocked', PLANNER_PRESET)
  failed.model = agent.model
  const warn = console.warn
  try {
    console.warn = () => {}
    await dispatch(strictHarness, failed, 'startup')
    await dispatch(strictHarness, failed, 'startup')
  } finally { console.warn = warn }
  const firstFailure = await request(strictHarness, failed).catch(error => error)
  const restored = childAgent('mr14-resume', PLANNER_PRESET, [{ type: 'turn/end', data: { reason: { kind: 'error', error: PLANNER_BLOCKED_REASON } } }])
  restored.model = agent.model
  await dispatch(strictHarness, restored, 'resume')
  const restoredFailure = await request(strictHarness, restored).catch(error => error)
  checkTrue('MR14 稳定严格失败和冷恢复仍阻断请求且不重复查询', firstFailure.message === PLANNER_BLOCKED_REASON && restoredFailure.message === PLANNER_BLOCKED_REASON && strictCalls === 1 && selected.length === beforeSelection + 2)
}

// 0.3.0 宿主 tools 服务面的最小桩。生产取数面只剩三条（见 lib/host/tools.js）：
//   registrations.getAll(scope) → 转调 registry.getAll(scope)：restriction 之后的定义列表（宿主 registrations 同形取数对象）
//   names(scope)               → { restrictable: Set, known: Set }：restriction 之前的可收窄名，restrictable 必须是 Set，否则折叠为 null
//   include(registry)          → 保存传入 registry 并返回幂等 disposer：宿主 tools.include 的收编语义（自建 subset 收编）
// schemas／definitions／view 桩已随 G1 收窄删除：生产不再调用它们，留着只会让测试继续假绿（历史盲区）。
function makeToolsServiceMock(schemas) {
  const definitions = Array.isArray(schemas) ? schemas : []
  const restrictable = new Set(definitions
    .map((schema) => (schema !== null && typeof schema === 'object' ? schema.name : undefined))
    .filter((name) => typeof name === 'string'))
  // 宿主 registrations 是服务自持有的取数对象（{ get(name, scope), getAll(scope) }，箭头函数自绑）；这里只保留 getAll 一层转发。
  const registry = { getAll: (scope) => definitions }
  const included = []
  const service = {
    registrations: { getAll: (scope) => registry.getAll(scope) },
    names: (scope) => ({ restrictable, known: new Set(restrictable) }),
    include: (value) => {
      included.push(value)
      let active = true
      return () => {
        if (!active) return
        active = false
        const at = included.indexOf(value)
        if (at >= 0) included.splice(at, 1)
      }
    },
    register: () => {},
    get: (name, scope) => registry.getAll(scope).find((schema) => schema !== null && typeof schema === 'object' && schema.name === name),
    getAll: (scope) => registry.getAll(scope),
  }
  return { service, included, restrictable, registry }
}
function makeArmRecorder(schemas) {
  const calls = { restrict: [], released: 0 }
  const mock = makeToolsServiceMock(schemas)
  const tools = mock.service
  tools.restrict = (filter) => {
    calls.restrict.push(filter)
    return () => { calls.released += 1 }
  }
  return { calls, tools, included: mock.included }
}
function makeArmAgent(id, toolsStub, withAppend) {
  const session = withAppend
    ? makeRouteSession({ id, origin: 'main', cwd: 'C:/work' })
    : { header: { id, origin: 'main', cwd: 'C:/work' }, snapshotEvents: () => [] }
  return {
    session,
    ctx: { get: (name) => (name === 'tools' ? toolsStub : undefined) },
    options: {},
    model: { select: () => {}, current: () => undefined },
  }
}
{
  const armSchemas = [{ name: 'read' }, { name: 'pwsh' }, { name: 'write' }, { name: 'edit' }, { name: 'extra_plan_gate' }]
  const armRecorder = makeArmRecorder(armSchemas)
  const armAgent = makeArmAgent('boot-restrict-main', armRecorder.tools, true)
  const harnessArmNative = makeHarness({ anchoredBootstrap: true, ptcRuntime: null })
  await fireAgentCreatedForArm(harnessArmNative, armAgent)
  const armAllow = armRecorder.calls.restrict.length === 1 && Array.isArray(armRecorder.calls.restrict[0].allow)
    ? armRecorder.calls.restrict[0].allow.join('|')
    : null
  checkTrue('R15 真实 Session 引导期 arm：restrict allow 为配置集与 schema 交集（pwsh|read）', armAllow === 'pwsh|read')
  // R15a：夹具 schema 已含 extra_plan_gate，修复前「核心能力补齐」分支会把它追加进 allow（R15 一并失败），
  // 修复后引导期 allow 只由 bootstrapShellTools 与 bootstrapCommonTools 组成，gate 不得进入 allow。
  const armAllowNames = armRecorder.calls.restrict.length === 1 && Array.isArray(armRecorder.calls.restrict[0].allow) ? armRecorder.calls.restrict[0].allow : []
  checkTrue('R15a 引导期 allow 不含 extra_plan_gate（修复前补齐分支会让 gate 进入 allow，修复后不再补齐）', armAllowNames.length > 0 && !armAllowNames.includes('extra_plan_gate'))
  preExecute(harnessArmNative, armAgent, 'read', { file_path: 'README.md' })
  checkTrue('R17 引导期结束后 release：restrict disposer 被调用恰一次', armRecorder.calls.released === 1)
}
{
  const armSchemas = [{ name: 'run_code' }]
  const ptcRecorder = makeArmRecorder(armSchemas)
  const ptcAgent = makeArmAgent('boot-restrict-ptc', ptcRecorder.tools, true)
  const harnessArmPtc = makeHarness({ anchoredBootstrap: true })
  await fireAgentCreatedForArm(harnessArmPtc, ptcAgent)
  checkTrue('R16 schemas 折叠为仅 run_code（PTC 折叠）跳过收窄：restrict 未被调用', ptcRecorder.calls.restrict.length === 0)
{
  // register 第二参 { when } 已被宿主删除（G1 收窄）：相位屏蔽改为「插件根 include 一次 + 每 agent set(agent, names)」，
  // 名字集由 runtimeLifecycle.toolNamesFor 按相位与角色产出。W 系列改为断言该名字集（不再断言注册期 when 透传）。
  const { createRuntimeLifecycle } = await import('../../lib/runtime-lifecycle.js')
  const makeSubsetRecorder = () => {
    const sets = []
    return {
      sets,
      subset: {
        set(agent, names) { sets.push({ agent, names: [...names] }) },
        getAll: () => [],
      },
    }
  }
  const namesAgentOf = (id, extra = {}) => ({ session: { header: { id, ...extra } }, ctx: undefined })
  function lifecycleOf(options = {}) {
    const recorder = makeSubsetRecorder()
    const lifecycle = createRuntimeLifecycle({
      isSubagentChild: options.isSubagentChild === undefined ? () => false : options.isSubagentChild,
      isPlannerChild: options.isPlannerChild === undefined ? () => false : options.isPlannerChild,
      toolSchemasOf: options.toolSchemasOf === undefined ? () => [] : options.toolSchemasOf,
      schemasHasWriteTools: options.schemasHasWriteTools === undefined ? () => false : options.schemasHasWriteTools,
      isRunCodeSubCall: () => false,
      runCodeDispatchCapText: '',
      isBootstrapPhase: options.isBootstrapPhase,
      isAnchoredBootstrapPhase: options.isAnchoredBootstrapPhase,
    })
    return { recorder, lifecycle }
  }
  {
    // W1/W2 引导期：名字集为空 → 四个工具（save_plan/save_probe/edit_plan_draft/extra_plan_gate）全部不可见
    const { recorder, lifecycle } = lifecycleOf({ isBootstrapPhase: () => true })
    const agent = namesAgentOf('v030-w1')
    check('W1 引导期 toolNamesFor 名字集为空（等价旧 when=false 的相位屏蔽）', lifecycle.toolNamesFor(agent), [])
    lifecycle.applyToolSubset(agent, recorder.subset)
    check('W2 引导期 applyToolSubset 下发空名字集且只 set 一次', recorder.sets.length === 1 ? recorder.sets[0].names : null, [])
  }
  {
    // W3 L 相（首个 tool/call 之后）：主会话拿到 save_plan/edit_plan_draft/save_probe/extra_plan_gate 全组
    const { recorder, lifecycle } = lifecycleOf({ isBootstrapPhase: () => false })
    const agent = namesAgentOf('v030-w3')
    const expected = ['edit_plan_draft', 'extra_plan_gate', 'save_plan', 'save_probe']
    check('W3 L 相主会话 toolNamesFor 名字集为四个工具', lifecycle.toolNamesFor(agent).slice().sort(), expected)
    lifecycle.applyToolSubset(agent, recorder.subset)
    check('W3b L 相 applyToolSubset 下发同一名字集', recorder.sets.length === 1 ? recorder.sets[0].names.slice().sort() : null, expected)
  }
  {
    // W4 子代理（非 planner、已挂待认领计数、schemas 无写）：只经认领拿到 save_probe，无 save_plan 与 gate
    const { lifecycle } = lifecycleOf({ isBootstrapPhase: () => false, isSubagentChild: () => true })
    lifecycle.recordProbeClaim('v030-w4-parent')
    const child = namesAgentOf('v030-w4-child', { parentSession: 'v030-w4-parent' })
    check('W4 匿名子代理认领后名字集只含 save_probe', lifecycle.toolNamesFor(child), ['save_probe'])
  }
  {
    // W5 相位判据抛错：applyToolSubset 必须吞错只 warn、不向钩子抛出且不刷新名字集
    const { recorder, lifecycle } = lifecycleOf({ isBootstrapPhase: () => { throw new Error('phase down') } })
    const agent = namesAgentOf('v030-w5')
    const warnings = []
    const previousWarn = console.warn
    console.warn = (...items) => { warnings.push(items.map(String).join(' ')) }
    let thrown = null
    try { lifecycle.applyToolSubset(agent, recorder.subset) } catch (error) { thrown = error } finally { console.warn = previousWarn }
    checkTrue('W5 isBootstrapPhase 抛错时 applyToolSubset 不抛、不 set 名字集且恰一条刷新失败告警', thrown === null && recorder.sets.length === 0 && warnings.filter((message) => message.includes('per-agent tool subset refresh failed')).length === 1)
  }
  // ── W6+：toolNamesFor 新判据（isAnchoredBootstrapPhase 优先，角色名单与顺序不变） ──
  const wExpectedTools = Object.freeze({
    main: Object.freeze(['edit_plan_draft', 'extra_plan_gate', 'save_plan', 'save_probe']),
    planner: Object.freeze(['edit_plan_draft', 'save_plan']),
    prober: Object.freeze(['save_probe']),
  })
  const wSorted = (names) => Array.isArray(names) ? [...names].sort() : null
  {
    // W6 A=1 main 属锚定引导目标：F 相位返回空集，applyToolSubset 只 set 一次。
    const { recorder, lifecycle } = lifecycleOf({ isBootstrapPhase: () => true, isAnchoredBootstrapPhase: () => true })
    const agent = namesAgentOf('v030-w6-main-a1-f')
    check('W6 A=1 main 锚定 F：toolNamesFor 名字集为空', wSorted(lifecycle.toolNamesFor(agent)), [])
    lifecycle.applyToolSubset(agent, recorder.subset)
    check('W6b A=1 main 锚定 F：applyToolSubset 下发空集且只 set 一次', recorder.sets.length === 1 ? wSorted(recorder.sets[0].names) : null, [])
  }
  {
    // W7 A=0 main：即使 isBootstrapPhase=true，锚定判据=false 也不隐藏插件工具，F 首请求即四工具。
    const { recorder, lifecycle } = lifecycleOf({ isBootstrapPhase: () => true, isAnchoredBootstrapPhase: () => false })
    const agent = namesAgentOf('v030-w7-main-a0-f')
    check('W7 A=0 main F：非锚定仍给主角色四工具', wSorted(lifecycle.toolNamesFor(agent)), wExpectedTools.main)
    lifecycle.applyToolSubset(agent, recorder.subset)
    check('W7b A=0 main F：applyToolSubset 下发四工具且只 set 一次', recorder.sets.length === 1 ? wSorted(recorder.sets[0].names) : null, wExpectedTools.main)
  }
  {
    // W8 A=1 planner：F 属锚定目标返回空集；进入 L 后仅恢复 save_plan/edit_plan_draft。
    let anchoredPhase = true
    const { recorder, lifecycle } = lifecycleOf({ isBootstrapPhase: () => anchoredPhase, isAnchoredBootstrapPhase: () => anchoredPhase, isSubagentChild: () => true, isPlannerChild: () => true })
    const agent = namesAgentOf('v030-w8-planner-a1')
    check('W8 A=1 planner 锚定 F：toolNamesFor 名字集为空', wSorted(lifecycle.toolNamesFor(agent)), [])
    anchoredPhase = false
    check('W8b A=1 planner L：toolNamesFor 仅 save_plan/edit_plan_draft', wSorted(lifecycle.toolNamesFor(agent)), wExpectedTools.planner)
    lifecycle.applyToolSubset(agent, recorder.subset)
    check('W8c A=1 planner L：applyToolSubset 下发两工具且只 set 一次', recorder.sets.length === 1 ? wSorted(recorder.sets[0].names) : null, wExpectedTools.planner)
  }
  {
    // W9 A=0 planner：非锚定，F 首请求即得 save_plan/edit_plan_draft，无 save_probe/extra_plan_gate。
    const { recorder, lifecycle } = lifecycleOf({ isBootstrapPhase: () => true, isAnchoredBootstrapPhase: () => false, isSubagentChild: () => true, isPlannerChild: () => true })
    const agent = namesAgentOf('v030-w9-planner-a0', { agentPreset: 'extra-plan-planner' })
    check('W9 A=0 planner F：toolNamesFor 仅 save_plan/edit_plan_draft', wSorted(lifecycle.toolNamesFor(agent)), wExpectedTools.planner)
    lifecycle.applyToolSubset(agent, recorder.subset)
    check('W9b A=0 planner F：applyToolSubset 下发两工具且只 set 一次', recorder.sets.length === 1 ? wSorted(recorder.sets[0].names) : null, wExpectedTools.planner)
  }
  {
    // W10 精确 prober 预设：非锚定，F 首请求 SDK 只含 save_probe 插件工具。
    const { recorder, lifecycle } = lifecycleOf({ isBootstrapPhase: () => true, isAnchoredBootstrapPhase: () => false, isSubagentChild: () => true, isPlannerChild: () => false })
    const agent = namesAgentOf('v030-w10-prober-f', { agentPreset: 'extra-plan-prober' })
    check('W10 prober 预设 F：toolNamesFor 仅 save_probe', wSorted(lifecycle.toolNamesFor(agent)), wExpectedTools.prober)
    lifecycle.applyToolSubset(agent, recorder.subset)
    check('W10b prober 预设 F：applyToolSubset 下发 save_probe 且只 set 一次', recorder.sets.length === 1 ? wSorted(recorder.sets[0].names) : null, wExpectedTools.prober)
  }
  {
    // W11 匿名只读子代理（无 agentPreset）已由父 pending claim 放行：F 仅 save_probe；两次取用只扣一次 claim。
    const { recorder, lifecycle } = lifecycleOf({ isBootstrapPhase: () => true, isAnchoredBootstrapPhase: () => false, isSubagentChild: () => true, isPlannerChild: () => false, toolSchemasOf: () => [{ name: 'read' }], schemasHasWriteTools: () => false })
    const parentId = 'v030-w11-parent'
    lifecycle.recordProbeClaim(parentId)
    lifecycle.recordProbeClaim(parentId)
    const child = namesAgentOf('v030-w11-child', { parentSession: parentId })
    check('W11 匿名只读子代理已认领 F：toolNamesFor 仅 save_probe', wSorted(lifecycle.toolNamesFor(child)), wExpectedTools.prober)
    check('W11a 匿名只读子代理首次取用扣 1 个 pending claim（2→1）', lifecycle.pendingProbeCount(parentId), 1)
    check('W11b 匿名只读子代理二次取用稳定仅 save_probe', wSorted(lifecycle.toolNamesFor(child)), wExpectedTools.prober)
    check('W11c 连续两次取用只扣一次 quota，pending claim 保持 1', lifecycle.pendingProbeCount(parentId), 1)
    lifecycle.applyToolSubset(child, recorder.subset)
    check('W11d 已认领子代理 F：applyToolSubset 下发 save_probe 且只 set 一次、不重复扣 quota', recorder.sets.length === 1 && JSON.stringify(wSorted(recorder.sets[0].names)) === JSON.stringify(wExpectedTools.prober) && lifecycle.pendingProbeCount(parentId) === 1, true)
  }
  {
    // W12 显式 executor/reviewer 预设即使父有 pending claim 也不回退为匿名认领：F 名单为空且不消费 claim。
    const parentId = 'v030-w12-parent'
    const { lifecycle } = lifecycleOf({ isBootstrapPhase: () => true, isAnchoredBootstrapPhase: () => false, isSubagentChild: () => true, isPlannerChild: () => false, toolSchemasOf: () => [{ name: 'read' }], schemasHasWriteTools: () => false })
    lifecycle.recordProbeClaim(parentId)
    for (const preset of ['extra-plan-executor', 'extra-plan-reviewer']) {
      const agent = namesAgentOf('v030-w12-' + preset, { parentSession: parentId, agentPreset: preset })
      check('W12 ' + preset + ' 显式预设 F（有 pending claim）：toolNamesFor 为空且不消费 claim', wSorted(lifecycle.toolNamesFor(agent)), [])
    }
    check('W12a executor/reviewer 显式预设不消费 pending claim（保持 1）', lifecycle.pendingProbeCount(parentId), 1)
  }
  {
    // W13 锚定判据抛错：applyToolSubset 必须吞错、恰一条 warn、不 set，不向钩子抛出。
    const { recorder, lifecycle } = lifecycleOf({ isBootstrapPhase: () => false, isAnchoredBootstrapPhase: () => { throw new Error('anchor down') } })
    const agent = namesAgentOf('v030-w13-anchor-throw')
    const warnings = []
    const previousWarn = console.warn
    console.warn = (...items) => { warnings.push(items.map(String).join(' ')) }
    let thrown = null
    try { lifecycle.applyToolSubset(agent, recorder.subset) } catch (error) { thrown = error } finally { console.warn = previousWarn }
    checkTrue('W13 isAnchoredBootstrapPhase 抛错时 applyToolSubset 不抛、不 set 名字集且恰一条刷新失败告警', thrown === null && recorder.sets.length === 0 && warnings.filter((message) => message.includes('per-agent tool subset refresh failed')).length === 1 && warnings.some((message) => message.includes('anchor down')))
  }
}
}
{
  const armSchemas = [{ name: 'read' }, { name: 'pwsh' }]
  const nonPtcRecorder = makeArmRecorder(armSchemas)
  const nonPtcAgent = makeArmAgent('boot-restrict-nonptc', nonPtcRecorder.tools, true)
  const harnessArmNonPtc = makeHarness({ anchoredBootstrap: true })
  await fireAgentCreatedForArm(harnessArmNonPtc, nonPtcAgent)
  checkTrue('R16b ptcRuntime 存在但 schemas 非折叠：restrict 被调用恰一次', nonPtcRecorder.calls.restrict.length === 1)
}
{
  const armSchemas = [{ name: 'read' }, { name: 'pwsh' }]
  const noAppendRecorder = makeArmRecorder(armSchemas)
  const noAppendAgent = makeArmAgent('boot-restrict-noappend', noAppendRecorder.tools, false)
  const harnessArmNoAppend = makeHarness({ anchoredBootstrap: true, ptcRuntime: null })
  await fireAgentCreatedForArm(harnessArmNoAppend, noAppendAgent)
  checkTrue('R18 无 session.append 的夹具不 arm（路线 A）', noAppendRecorder.calls.restrict.length === 0)
}

// ── RC-LOG：使用真实入口回调对拍两类 JSONL 与路径降级 ──
{
  const w = join(ROUTE_FIXTURE.root, 'diagnostics-w')
  const h = ROUTE_FIXTURE.home
  const reqName = 'extra-plan-request-errors.jsonl'
  const agentName = 'extra-plan-agent-errors.jsonl'
  const hLogs = join(h, 'logs', 'dsh-extra-plan')
  const wLogs = join(w, '.extra-plan', 'logs')
  const outside = join(ROUTE_FIXTURE.root, 'diagnostics-outside')
  const directoryLeaf = join(w, 'logs', 'directory.jsonl')
  mkdirSync(directoryLeaf, { recursive: true })
  const expectedHooks = [
    ['agent/inbox/claimed', false], ['agent-preset/selected', false], ['agent/status', false],
    ['agent/created', false], ['agent/pre-step', true], ['agent/pre-step', false],
    ['agent/request-finish', false], ['agent/error', false], ['agent/disposed', false], ['system-prompt/assemble', false],
    ['agent/request', false], ['tools/pre-execute', false], ['tools/post-execute', false],
  ]
  const diagnosticRootServices = (home, homeProvider) => (name) => name === 'profileContext' && home !== undefined ? { home }
    : name === 'dshHomePath' && homeProvider !== undefined ? () => homeProvider : undefined
  function diagnosticHarness(diagFile, home, homeProvider) {
    const hookOrder = []
    const listeners = {}
    const ctx = {
      get: diagnosticRootServices(home, homeProvider),
      effect: (fn) => fn(),
      on(name, fn, options) {
        hookOrder.push([name, options?.prepend === true])
        ;(listeners[name] ??= []).push(fn)
      },
    }
    plugin.apply(ctx, withGateWords({ diagFile }))
    return { listeners, hookOrder }
  }
  const readRows = (path) => readFileSync(path, 'utf8').trimEnd().split(/\r?\n/).map((line) => JSON.parse(line))
  const withoutTs = ({ ts, ...row }) => row
  const validTs = ({ ts }) => typeof ts === 'string' && Number.isFinite(Date.parse(ts)) && new Date(ts).toISOString() === ts
  const warnings = []
  const originalWarn = console.warn
  const previousHome = process.env.DSH_HOME
  const sessionId = 'rc-log-fixture'
  const agent = { session: { header: { id: sessionId, cwd: w } } }
  let error
  for (let i = 9; i >= 0; i -= 1) {
    error = Object.assign(new Error(i === 0 ? 'x'.repeat(450) : 'cause-' + i, { cause: error }), { code: i })
  }
  const chain = Array.from({ length: 8 }, (_, i) => ({ name: 'Error', message: i === 0 ? 'x'.repeat(400) : 'cause-' + i, code: String(i) }))
  // 0.4 agent/request-finish：reason.kind 标明尝试结果，失败信息在 reason.failure，provider 在 config.provider。
  const failure = Object.freeze({ message: 'x'.repeat(450), code: 'TRANSPORT', requestId: 'rc-request', traceId: 'rc-trace', status: 503 })
  const request = { agent, turn: 3, step: 1, attemptId: 'rc-log-attempt', config: { provider: 'fixture-provider' }, reason: { kind: 'error', failure } }
  const retry = { kind: 'retry' }
  const rejection = new Error('RC-LOG terminal sentinel')
  const requestAt = (listeners, payload, next) => runWaterfall(listeners, 'agent/request-finish', payload, next)
  try {
    delete process.env.DSH_HOME
    console.warn = (...args) => {
      if (/^extra-plan: (agent-error|request-error) diagnostics write failed: /.test(String(args[0]))) warnings.push(args[0])
      else originalWarn(...args)
    }
    const { listeners, hookOrder } = diagnosticHarness(undefined, h)
    check('RC-LOG1 入口导出', Object.keys(plugin), ['Config', 'PROBE_LIMITS', 'additionalWorkspaceRootsForExec', 'apply', 'decisions', 'extractProbeEvidenceRefs', 'inject', 'malformedRecovery', 'name', 'recordAgentError'])
    check('RC-LOG2 全部 Hook 注册顺序与 prepend', hookOrder, expectedHooks)
    const hReq = join(hLogs, reqName)
    const hAgent = join(hLogs, agentName)
    let nextCalls = 0
    const nextSawNoLog = []
    const action = await requestAt(listeners, request, () => { nextCalls += 1; nextSawNoLog.push(!existsSync(hReq)); return retry })
    let rejected
    try {
      await requestAt(listeners, { ...request, step: 2, attemptId: 'rc-aborted', reason: { kind: 'aborted', failure: { message: 'adapter aborted', code: 'ABORTED' } } }, () => {
        nextCalls += 1
        nextSawNoLog.push(readRows(hReq).length === 1)
        throw rejection
      })
    } catch (error) { rejected = error }
    checkTrue('RC-LOG3 next 各恰一次且在落盘前、retry 与拒因保持引用', nextCalls === 2 && nextSawNoLog.every(Boolean) && action === retry && rejected === rejection)
    const hRequestRows = readRows(hReq)
    check('RC-LOG4 RC error/aborted 两行、关联字段和无 cause 的快照', hRequestRows.map(withoutTs), [
      { sessionId, role: 'main', turn: 3, step: 1, provider: 'fixture-provider', message: 'x'.repeat(400), code: 'TRANSPORT', attemptId: 'rc-log-attempt', requestId: 'rc-request', traceId: 'rc-trace', status: 503, causeChain: [] },
      { sessionId, role: 'main', turn: 3, step: 2, provider: 'fixture-provider', message: 'adapter aborted', code: 'ABORTED', attemptId: 'rc-aborted', causeChain: [] },
    ])
    let successCalls = 0
    const success = await requestAt(listeners, { ...request, reason: { kind: 'stop' } }, () => { successCalls += 1; return retry })
    checkTrue('RC-LOG4a 成功仅透传 next，不追加失败诊断', successCalls === 1 && success === retry && readRows(hReq).length === 2)
    const emitResult = listeners['agent/error'][0]({ agent, turn: 3, step: 2, error })
    const hAgentRows = readRows(hAgent)
    checkTrue('RC-LOG5 agent/error 返回 void 且回调返回前已落盘', emitResult === undefined && hAgentRows.length === 1)
    check('RC-LOG6 agent/error payload 与 cause 截断', hAgentRows.map(withoutTs), [{ sessionId, turn: 3, step: 2, chain }])
    checkTrue('RC-LOG7 H 两类 JSONL 均保留 ISO 时间戳', [...hRequestRows, ...hAgentRows].every(validTs))

    for (const [label, configured, target, home] of [
      ['W 裸名', undefined, join(wLogs, reqName), undefined],
      ['W 相对', 'logs/relative.jsonl', join(w, 'logs', 'relative.jsonl'), h],
      ['W 绝对', join(w, 'logs', 'absolute.jsonl'), join(w, 'logs', 'absolute.jsonl'), h],
      ['H 绝对', join(hLogs, 'absolute.jsonl'), join(hLogs, 'absolute.jsonl'), h],
    ]) {
      const { listeners: hooks } = diagnosticHarness(configured, home)
      await requestAt(hooks, request, () => undefined)
      const rows = readRows(target)
      check('RC-LOG8 ' + label + ' 命中预期路径、行数及去 ts 字段', rows.map(withoutTs), hRequestRows.slice(0, 1).map(withoutTs))
      checkTrue('RC-LOG9 ' + label + ' ISO 时间戳', rows.length === 1 && rows.every(validTs))
    }
    const rawOnlyRoot = join(ROUTE_FIXTURE.root, 'diagnostics-raw-only')
    for (const [index, rawHome] of ['relative-host', '~/.dsh', rawOnlyRoot].entries()) {
      process.env.DSH_HOME = rawHome
      const basename = 'raw-home-' + index + '.jsonl'
      const { listeners: hooks } = diagnosticHarness(basename, h)
      const start = warnings.length
      await requestAt(hooks, request, () => retry)
      const target = join(hLogs, basename)
      checkTrue('RC-LOG8a raw DSH_HOME 变体 ' + index + ' 不改变可信 H 日志落点', existsSync(target) && readRows(target).length === 1 && !existsSync(join(wLogs, basename)) && !existsSync(rawOnlyRoot) && warnings.length === start)
    }
    const rawOnlyBasename = 'raw-only.jsonl'
    const { listeners: rawOnlyHooks } = diagnosticHarness(rawOnlyBasename)
    await requestAt(rawOnlyHooks, request, () => retry)
    const rawOnlyFallback = join(wLogs, rawOnlyBasename)
    checkTrue('RC-LOG8b 只有 raw DSH_HOME 时仍只写 W 裸名备用目录', existsSync(rawOnlyFallback) && readRows(rawOnlyFallback).length === 1 && !existsSync(rawOnlyRoot) && !existsSync(join(hLogs, rawOnlyBasename)))
    for (const [label, home, provider, state, root] of [
      ['无可信源', undefined, undefined, 'missing', null],
      ['仅 profile', h, undefined, 'valid', h],
      ['仅 provider', undefined, h, 'valid', h],
      ['可信源一致', h, h, 'valid', h],
      ['可信源冲突', h, w, 'conflict', null],
      ['profile 非法', 'relative-host', h, 'invalid', null],
      ['provider 非法', h, 'relative-host', 'invalid', null],
    ]) {
      const facts = profileFacts({ get: diagnosticRootServices(home, provider) })
      check('RC-LOG9a raw DSH_HOME 不参与状态决议：' + label, [facts.hostState, facts.hostDataRoot], [state, root])
    }
    // 保留 raw 绝对异值，同时验证可信冲突/非法的下游错误码。
    for (const [label, configured, home, provider, untouched, reason] of [
      ['H 非法裸名', 'invalid.jsonl', 'relative-host', undefined, join(wLogs, 'invalid.jsonl'), 'resolve-target [HOST_ROOT_INVALID]'],
      ['H 冲突裸名', 'conflict.jsonl', h, w, join(wLogs, 'conflict.jsonl'), 'resolve-target [HOST_ROOT_CONFLICT]'],
      ['范围外绝对路径', join(outside, 'diagnostics.jsonl'), h, undefined, outside, 'resolve-target [ROOT_ESCAPE]'],
      ['目录占叶', directoryLeaf, h, undefined, null, 'preflight-file [TARGET_TYPE]'],
    ]) {
      const { listeners: hooks } = diagnosticHarness(configured, home, provider)
      const start = warnings.length
      const first = await requestAt(hooks, request, () => retry)
      const second = await requestAt(hooks, request, () => retry)
      checkTrue('RC-LOG10 ' + label + ' 无写入且此 apply 只告警一次', first === retry && second === retry && warnings.length - start === 1 &&
        warnings.at(-1).startsWith('extra-plan: request-error diagnostics write failed: ' + reason + ': ') &&
        (untouched === null ? readdirSync(directoryLeaf).length === 0 : !existsSync(untouched)) && !existsSync(join(hLogs, 'invalid.jsonl')) && !existsSync(join(hLogs, 'conflict.jsonl')) && !existsSync(rawOnlyRoot))
    }
    const badA = diagnosticHarness(undefined, 'relative-host')
    const badB = diagnosticHarness(undefined, 'relative-host')
    const start = warnings.length
    badA.listeners['agent/error'][0]({ agent, error })
    badB.listeners['agent/error'][0]({ agent, error })
    plugin.recordAgentError({ error })
    check('RC-LOG11 回合诊断告警跨 apply 与公开直呼只一次', warnings.slice(start), ['extra-plan: agent-error diagnostics write failed: resolve-target [HOST_ROOT_INVALID]: 宿主日志根事实非法'])
  } finally {
    console.warn = originalWarn
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
  }
}

// ── M10：真实 fixture JSONL 的 F/L 配额、隔离、失败细节与业务等价取证 ──
{
  const G2_DIAG_FILE = join(ROUTE_FIXTURE.home, 'logs', 'dsh-extra-plan', 'extra-plan-anchored.jsonl')
  const G2_SESSION_PREFIX = 'g2-m10-'
  const g2RowsFor = (sessionId) => {
    if (!existsSync(G2_DIAG_FILE)) return []
    const rows = []
    const lines = readFileSync(G2_DIAG_FILE, 'utf8').split(/\r?\n/).filter((line) => line.trim() !== '')
    for (const line of lines) {
      try {
        const row = JSON.parse(line)
        if (row !== null && typeof row === 'object' && row.sessionId === sessionId) rows.push(row)
      } catch (error) {
      }
    }
    return rows
  }
  const g2Tool = (name) => ({
    name,
    description: 'G2 ' + name,
    parameters: { type: 'object', properties: {}, additionalProperties: true },
    output: { type: 'object', additionalProperties: true },
  })
  const g2SchemasFor = (mode) => mode === 'ptc'
    ? [g2Tool('run_code')]
    : ['read', 'pwsh', 'write', 'edit', 'cordis_inspect'].map((name) => g2Tool(name))
  const g2ToolsFor = (mode) => g2SchemasFor(mode).map((schema) => ({ ...schema }))
  const g2SectionsFor = (mode) => [
    { name: 'extra-plan-bootstrap', text: 'G2 persona sentinel' },
    { name: 'tool:read', text: 'G2 read sentinel' },
    ...(mode === 'ptc' ? [{ name: 'tools:ptc-only', text: 'G2 ptc sentinel' }] : []),
    { name: 'tools:sdk', text: 'G2 SDK sentinel' },
    { name: 'tool:cordis', text: 'G2 Cordis sentinel' },
  ]
  const g2AllRestrictableNames = (schemas) => new Set([
    ...schemas.map((schema) => schema.name),
    'cordis_inspect',
  ])
  function makeG2Recorder(schemas, options = {}) {
    const recorder = makeArmRecorder(schemas)
    const restrictableNames = options.restrictableNames === undefined
      ? g2AllRestrictableNames(schemas)
      : new Set(options.restrictableNames)
    // 0.3.0 取数面：restriction 之前的可收窄名只经宿主 names(scope).restrictable 取。
    recorder.tools.names = (scope) => ({ restrictable: restrictableNames, known: new Set(restrictableNames) })
    const originalRestrict = recorder.tools.restrict
    if (options.restrictMode !== undefined) {
      recorder.tools.restrict = (filter) => {
        recorder.calls.restrict.push(filter)
        if (options.restrictMode === 'non-function') return 'g2-non-function-disposer'
        if (options.restrictMode === 'throw') throw new Error('g2 arm throw')
        if (options.restrictMode === 'release-throw') {
          return () => {
            recorder.calls.released += 1
            throw new Error('g2 release throw')
          }
        }
        return originalRestrict(filter)
      }
    }
    if (options.noRestrict === true) delete recorder.tools.restrict
    return recorder
  }
  const G2_ROLE_PRESETS = Object.freeze({
    main: null,
    planner: PLANNER_PRESET,
    executor: 'extra-plan-executor',
    reviewer: 'extra-plan-reviewer',
    probe: 'extra-plan-prober',
  })
  const g2DiagnosticRoleOf = (role) => role === 'main' ? 'main' : role === 'planner' ? 'planner' : 'executor'
  function makeG2Agent(sessionId, role, recorder, query) {
    const agentPreset = G2_ROLE_PRESETS[role]
    const header = {
      id: sessionId,
      cwd: 'C:/work',
      ...(agentPreset === null ? {} : { origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', agentPreset }),
    }
    const session = makeRouteSession(header)
    const agent = {
      session,
      options: { model: 'deepseek-v4-pro' },
      ctx: undefined,
      model: { select: () => {}, current: () => undefined },
    }
    agent.ctx = {
      get: (name) => {
        if (name === 'tools') return recorder === null ? undefined : recorder.tools
        if (name === 'sessionQuery') {
          query.gets += 1
          return {
            observeSession: () => {
              query.observes += 1
              return {
                events: session.snapshotEvents(),
                [Symbol.dispose]() { query.disposes += 1 },
              }
            },
          }
        }
        return undefined
      },
    }
    return agent
  }
  const g2AssemblySignature = (assembly) => ({
    tools: Array.isArray(assembly?.tools)
      ? assembly.tools.map((tool) => tool === null || typeof tool !== 'object' ? tool : { name: tool.name, description: tool.description, parameters: tool.parameters, output: tool.output })
      : assembly?.tools === undefined ? null : assembly.tools,
    sections: Array.isArray(assembly?.sections)
      ? assembly.sections.map((section) => section === null || typeof section !== 'object' ? section : { name: section.name, text: section.text })
      : assembly?.sections === undefined ? null : assembly.sections,
    contexts: Array.isArray(assembly?.contexts) ? assembly.contexts : assembly?.contexts === undefined ? null : assembly.contexts,
  })
  const g2AllSame = (values) => values.length > 0 && values.every((value) => isDeepStrictEqual(value, values[0]))
  const g2AppendToolCall = (agent, id) => agent.session.append('tool/call', { name: 'read', callId: id, arguments: '{}' })
  const g2NormalRows = (rows) => rows.filter((row) => row.event === 'assemble-diag')
  const g2FailureRows = (rows) => rows.filter((row) => row.event === 'arm-failed' || row.event === 'release-failed')

  const stressSessionId = G2_SESSION_PREFIX + 'stress'
  const stressQuery = { gets: 0, observes: 0, disposes: 0 }
  const stressRecorder = makeG2Recorder(g2SchemasFor('native'))
  const stressAgent = makeG2Agent(stressSessionId, 'main', stressRecorder, stressQuery)
  const stressHarness = makeHarness({ anchoredBootstrap: true, creativeMode: false, ptcRuntime: null })
  const stressTools = g2ToolsFor('native')
  const stressSections = g2SectionsFor('native')
  await fireAgentCreatedForArm(stressHarness, stressAgent)
  const stressBeforeF = stressQuery.observes
  const stressF = await Promise.all(Array.from({ length: 50 }, () => assemble(stressHarness, stressAgent, stressTools, stressSections)))
  const stressAfterF = stressQuery.observes
  g2AppendToolCall(stressAgent, 'g2-stress-tool-call')
  let stressNext = 0
  const stressRelease = preExecute(stressHarness, stressAgent, 'read', { file_path: 'g2-stress' }, undefined, () => { stressNext += 1 })
  const stressAfterRelease = stressQuery.observes
  const stressBeforeL = stressQuery.observes
  const stressL = await Promise.all(Array.from({ length: 50 }, () => assemble(stressHarness, stressAgent, stressTools, stressSections)))
  const stressAfterL = stressQuery.observes
  const stressRows = g2RowsFor(stressSessionId)
  const stressNormal = g2NormalRows(stressRows)
  const stressFRow = stressNormal.find((row) => row.keypoint === 'first-assembly')
  const stressLRow = stressNormal.find((row) => row.keypoint === 'first-after-tool-call')
  checkTrue('G2 stress 50次并发F与50次并发L真实JSONL恰有F/L各一条', stressNormal.length === 2 && stressFRow !== undefined && stressLRow !== undefined && g2FailureRows(stressRows).length === 0 && stressRows.every((row) => row.event === 'assemble-diag'))
  checkTrue('G2 stress 真实fixture按sessionId/keypoint隔离且phaseLease对齐F/L', stressFRow?.sessionId === stressSessionId && stressLRow?.sessionId === stressSessionId && stressFRow?.phase === 'first' && stressFRow?.phaseLease === 'first' && stressLRow?.phase === 'later' && stressLRow?.phaseLease === 'later')
  checkTrue('G2 stress phaseLease每阶段只查一次：F=1、L=1、租约dispose等量', stressAfterF - stressBeforeF === 1 && stressAfterL - stressBeforeL === 1 && stressQuery.gets === stressQuery.observes && stressQuery.observes === stressQuery.disposes)
  checkTrue('G2 stress recovery next恰一次且restrict/disposer次数保持原业务', stressRelease.kind === 'allow' && stressNext === 1 && stressRecorder.calls.restrict.length === 2 && stressRecorder.calls.released === 1 && stressAfterRelease - stressAfterF >= 0)
  checkTrue('G2 stress tools/sections/persona/SDK重复装配业务等价', g2AllSame(stressF.map(g2AssemblySignature)) && g2AllSame(stressL.map(g2AssemblySignature)) && stressF.length === 50 && stressL.length === 50)
  checkTrue('G2 stress F/L restrictions体现arm与恢复而非伪计数', stressFRow?.restrictions?.['anchored-bootstrap']?.active !== null && stressLRow?.restrictions?.['anchored-bootstrap']?.active === null && stressFRow?.restrictions?.['cordis-presentation']?.active !== null)

  const onlyLId = G2_SESSION_PREFIX + 'only-l'
  const onlyLQuery = { gets: 0, observes: 0, disposes: 0 }
  const onlyLRecorder = makeG2Recorder(g2SchemasFor('native'))
  const onlyLAgent = makeG2Agent(onlyLId, 'main', onlyLRecorder, onlyLQuery)
  const onlyLHarness = makeHarness({ anchoredBootstrap: true, creativeMode: true, ptcRuntime: null })
  g2AppendToolCall(onlyLAgent, 'g2-only-l-tool-call')
  const onlyLAssembly = await assemble(onlyLHarness, onlyLAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  const onlyLRows = g2RowsFor(onlyLId)
  checkTrue('G2 仅L恢复不补F：真实JSONL只有first-after-tool-call且装配未失败', g2NormalRows(onlyLRows).length === 1 && g2NormalRows(onlyLRows)[0].keypoint === 'first-after-tool-call' && g2FailureRows(onlyLRows).length === 0 && onlyLQuery.observes === 1 && g2AssemblySignature(onlyLAssembly).sections !== null)

  const onlyFId = G2_SESSION_PREFIX + 'only-f'
  const onlyFQuery = { gets: 0, observes: 0, disposes: 0 }
  const onlyFRecorder = makeG2Recorder(g2SchemasFor('native'))
  const onlyFAgent = makeG2Agent(onlyFId, 'main', onlyFRecorder, onlyFQuery)
  const onlyFHarness = makeHarness({ anchoredBootstrap: true, creativeMode: true, ptcRuntime: null })
  await fireAgentCreatedForArm(onlyFHarness, onlyFAgent)
  const onlyFAssembly = await assemble(onlyFHarness, onlyFAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  const onlyFRows = g2RowsFor(onlyFId)
  checkTrue('G2 仅F不造L：真实JSONL只有first-assembly且装配未失败', g2NormalRows(onlyFRows).length === 1 && g2NormalRows(onlyFRows)[0].keypoint === 'first-assembly' && g2FailureRows(onlyFRows).length === 0 && onlyFQuery.observes === 1 && g2AssemblySignature(onlyFAssembly).sections !== null)

  const sharedId = G2_SESSION_PREFIX + 'new-agent'
  const sharedHarness = makeHarness({ anchoredBootstrap: true, creativeMode: true, ptcRuntime: null })
  const sharedQueryA = { gets: 0, observes: 0, disposes: 0 }
  const sharedQueryB = { gets: 0, observes: 0, disposes: 0 }
  const sharedAgentA = makeG2Agent(sharedId, 'main', makeG2Recorder(g2SchemasFor('native')), sharedQueryA)
  const sharedAgentB = makeG2Agent(sharedId, 'main', makeG2Recorder(g2SchemasFor('native')), sharedQueryB)
  await fireAgentCreatedForArm(sharedHarness, sharedAgentA)
  await fireAgentCreatedForArm(sharedHarness, sharedAgentB)
  const sharedFA = await assemble(sharedHarness, sharedAgentA, g2ToolsFor('native'), g2SectionsFor('native'))
  g2AppendToolCall(sharedAgentA, 'g2-new-agent-a-tool-call')
  const sharedLA = await assemble(sharedHarness, sharedAgentA, g2ToolsFor('native'), g2SectionsFor('native'))
  const sharedFB = await assemble(sharedHarness, sharedAgentB, g2ToolsFor('native'), g2SectionsFor('native'))
  g2AppendToolCall(sharedAgentB, 'g2-new-agent-b-tool-call')
  const sharedLB = await assemble(sharedHarness, sharedAgentB, g2ToolsFor('native'), g2SectionsFor('native'))
  const sharedRows = g2RowsFor(sharedId)
  const sharedNormal = g2NormalRows(sharedRows)
  checkTrue('G2 新Agent同sessionId仍按WeakMap隔离：F/L各两条且每Agent查询两次', sharedNormal.length === 4 && sharedNormal.filter((row) => row.keypoint === 'first-assembly').length === 2 && sharedNormal.filter((row) => row.keypoint === 'first-after-tool-call').length === 2 && sharedQueryA.observes === 2 && sharedQueryB.observes === 2 && g2FailureRows(sharedRows).length === 0)
  checkTrue('G2 新Agent tools/sections/persona/SDK与同配置业务等价', isDeepStrictEqual(g2AssemblySignature(sharedFA), g2AssemblySignature(sharedFB)) && isDeepStrictEqual(g2AssemblySignature(sharedLA), g2AssemblySignature(sharedLB)))

  // 同一 Agent 重绑只换父预设；已注册的 Agent 自层限制保留，候选按各层限制取交集。
  for (const { label, ptc, anchoredBootstrap, creativeMode, expectedCount } of [
    { label: 'native三项', ptc: false, anchoredBootstrap: true, creativeMode: false, expectedCount: 3 },
    { label: '关闭引导/开启创意', ptc: false, anchoredBootstrap: false, creativeMode: true, expectedCount: 1 },
    { label: 'PTC折叠', ptc: true, anchoredBootstrap: true, creativeMode: false, expectedCount: 2 },
  ]) {
    const live = new Map()
    const options = { agents: { get: (id) => live.get(id) }, anchoredBootstrap, creativeMode, ptcRuntime: ptc ? undefined : null }
    const oldApply = makeHarness(options)
    const newApply = makeHarness(options)
    const inherited = ['read', 'pwsh', 'write', 'cordis_inspect', 'wait_agent']
    const program = g2Tool('run_code')
    function makeSwitchAgent(suffix) {
      const filters = new Set()
      const records = []
      let target = false
      let throwOnRelease = false
      const bindings = () => inherited.filter((name) => (!target || name !== 'write') && [...filters].every(({ allow, deny }) =>
        (allow === undefined || allow.includes(name)) && !deny?.includes(name)))
      const all = () => ptc ? [program] : bindings().map(g2Tool)
      const tools = { registrations: { getAll: all }, names: () => ({ restrictable: new Set(inherited) }), restrict(filter) {
        filters.add(filter)
        const record = { filter, disposed: 0 }
        records.push(record)
        return () => {
          record.disposed += 1
          filters.delete(filter)
          if (throwOnRelease) { throwOnRelease = false; throw new Error('fixture release after undo') }
        }
      } }
      const agent = makeG2Agent(G2_SESSION_PREFIX + 'switch-' + suffix + '-' + label, 'main', { tools }, {})
      agent.status = 'idle'
      live.set(agent.session.header.id, agent)
      return { agent, records, filters, rebind: (isTarget) => { target = isTarget }, failOneRelease: () => { throwOnRelease = true },
        capture: () => ({ schemas: all().map((schema) => schema.name), bindings: ptc ? bindings() : [] }) }
    }
    // 该事件 emit 首参是 sessionId 字符串、无作用域载体，宿主按作用域过滤为空，作用域内监听本就能收到，所以不再按 global 选项筛选。
    const emitSelection = (fixture, preset) => {
      for (const apply of [oldApply, newApply]) for (const listener of apply['agent-preset/selected']) listener(fixture.agent.session.header.id, preset)
    }
    const select = (fixture, preset) => {
      fixture.rebind(preset === 'cordis')
      fixture.agent.session.append('agent-preset/selected', { agentPreset: preset })
      emitSelection(fixture, preset)
    }
    const begin = (fixture, activeApply) => {
      fixture.agent.status = 'running'
      for (const apply of [oldApply, newApply]) for (const listener of apply['agent/status']) {
        if (apply === activeApply || apply.listenerOptions.get(listener)?.global) listener({ status: 'running', agent: fixture.agent })
      }
      // 与宿主顺序一致：这里拿快照，尚未执行任意 pre-step。
      return fixture.capture()
    }
    const roundTrip = makeSwitchAgent('round-trip')
    const away = makeSwitchAgent('away')
    const peer = makeSwitchAgent('peer')
    const direct = makeSwitchAgent('fresh-extra')
    const directTarget = makeSwitchAgent('fresh-target')
    for (const fixture of [roundTrip, away, peer]) await fireAgentCreatedForArm(oldApply, fixture.agent)
    await fireAgentCreatedForArm(newApply, direct.agent)
    directTarget.rebind(true)
    const peerFirst = peer.capture()
    check('PS ' + label + ' 创建时独立限制数量', roundTrip.records.length, expectedCount)
    checkTrue('PS ' + label + ' agent-preset/selected 订阅不带 global（该事件无作用域载体）', [oldApply, newApply].every((apply) => (apply['agent-preset/selected'] ?? []).length === 1 && apply.listenerOptions.get(apply['agent-preset/selected'][0])?.global !== true))
    emitSelection(roundTrip, 'cordis') // 没有已提交日志（例如选择失败）
    checkTrue('PS ' + label + ' 无提交时不撤任何限制', roundTrip.records.every((record) => record.disposed === 0))
    if (expectedCount === 3) away.failOneRelease()
    select(away, 'cordis')
    emitSelection(away, 'cordis')
    checkTrue('PS ' + label + ' 切离逐项仅撤一次，保留目标自身限制', away.records.every((record) => record.disposed === 1))
    check('PS ' + label + ' 目标首轮原生或PTC工具绑定等于直建目标', begin(away), directTarget.capture())
    select(roundTrip, 'cordis')
    select(roundTrip, 'extra-plan')
    emitSelection(roundTrip, 'cordis') // 旧目标通知不可清除回切标记
    check('PS ' + label + ' 切回前只解除旧代句柄', roundTrip.records.length, expectedCount)
    check('PS ' + label + ' 当前预设在pre-step前恢复首轮工具绑定', begin(roundTrip, newApply), direct.capture())
    begin(roundTrip, newApply)
    checkTrue('PS ' + label + ' 重复running不重挂且旧代不重挂', roundTrip.records.length === 2 * expectedCount
      && roundTrip.records.slice(0, expectedCount).every((record) => record.disposed === 1)
      && roundTrip.records.slice(expectedCount).every((record) => record.disposed === 0))
    check('PS ' + label + ' 并行会话工具面不变', peer.capture(), peerFirst)
    const replacement = makeSwitchAgent('peer')
    await fireAgentCreatedForArm(oldApply, replacement.agent)
    emitSelection(peer, 'cordis')
    checkTrue('PS ' + label + ' 同ID新Agent不消费旧对象通知', replacement.records.every((record) => record.disposed === 0))
    if (expectedCount === 3) checkTrue('PS 单项disposer异常有诊断不阻断其他两项', g2FailureRows(g2RowsFor(away.agent.session.header.id)).some((row) => row.event === 'release-failed'))
    // 同 ID 发生真正的代际重绑并提交（同代成功短路不发事件）。
    select(replacement, 'extra-plan')
    check('PS ' + label + ' 同ID提交移交给实际当前代', begin(replacement, newApply), direct.capture())
    checkTrue('PS ' + label + ' 同ID旧代句柄撤销且只由新代补挂', replacement.records.length === 2 * expectedCount
      && replacement.records.slice(0, expectedCount).every((record) => record.disposed === 1))
  }

  const applyId = G2_SESSION_PREFIX + 'new-apply'
  const applyQuery = { gets: 0, observes: 0, disposes: 0 }
  const applyHarnessA = makeHarness({ anchoredBootstrap: true, creativeMode: false, ptcRuntime: null })
  const applyHarnessB = makeHarness({ anchoredBootstrap: true, creativeMode: false, ptcRuntime: null })
  const applyAgent = makeG2Agent(applyId, 'main', makeG2Recorder(g2SchemasFor('native')), applyQuery)
  await fireAgentCreatedForArm(applyHarnessA, applyAgent)
  await fireAgentCreatedForArm(applyHarnessB, applyAgent)
  const applyAF = await assemble(applyHarnessA, applyAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  const applyRowsAfterAF = g2RowsFor(applyId)
  const applyBF = await assemble(applyHarnessB, applyAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  const applyRowsAfterBF = g2RowsFor(applyId)
  g2AppendToolCall(applyAgent, 'g2-new-apply-tool-call')
  const applyAL = await assemble(applyHarnessA, applyAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  const applyRowsAfterAL = g2RowsFor(applyId)
  const applyBL = await assemble(applyHarnessB, applyAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  const applyRows = g2RowsFor(applyId)
  checkTrue('G2 同Agent同sessionId跨两个独立apply：同相位各自新增F/L配额', g2NormalRows(applyRows).length === 4 && g2NormalRows(applyRowsAfterAF).length === 1 && g2NormalRows(applyRowsAfterBF).length === 2 && g2NormalRows(applyRowsAfterAL).length === 3 && g2NormalRows(applyRows).filter((row) => row.keypoint === 'first-assembly').length === 2 && g2NormalRows(applyRows).filter((row) => row.keypoint === 'first-after-tool-call').length === 2 && applyQuery.observes === 4 && applyQuery.observes === applyQuery.disposes && g2FailureRows(applyRows).length === 0)
  checkTrue('G2 跨apply两次F/L保持原tools/sections/persona/SDK投影', isDeepStrictEqual(g2AssemblySignature(applyAF), g2AssemblySignature(applyBF)) && isDeepStrictEqual(g2AssemblySignature(applyAL), g2AssemblySignature(applyBL)) && isDeepStrictEqual(g2AssemblySignature(applyAF), g2AssemblySignature(stressF[0])) && isDeepStrictEqual(g2AssemblySignature(applyAL), g2AssemblySignature(stressL[0])))

  const matrixRoles = ['main', 'planner', 'executor', 'reviewer', 'probe']
  const matrixModes = ['native', 'ptc']
  const matrixRows = []
  for (const role of matrixRoles) {
    for (const anchoredBootstrap of [false, true]) {
      for (const creativeMode of [false, true]) {
        for (const mode of matrixModes) {
          const label = role + '-' + (anchoredBootstrap ? 'A1' : 'A0') + '-' + (creativeMode ? 'C1' : 'C0') + '-' + mode
          const sessionId = G2_SESSION_PREFIX + 'matrix-' + label
          const query = { gets: 0, observes: 0, disposes: 0 }
          const recorder = makeG2Recorder(g2SchemasFor(mode))
          const agent = makeG2Agent(sessionId, role, recorder, query)
          const harness = makeHarness({ anchoredBootstrap, creativeMode, ...(mode === 'native' ? { ptcRuntime: null } : {}) })
          const tools = g2ToolsFor(mode)
          const sections = g2SectionsFor(mode)
          await fireAgentCreatedForArm(harness, agent)
          const f = await assemble(harness, agent, tools, sections)
          const fAgain = await assemble(harness, agent, tools, sections)
          g2AppendToolCall(agent, 'g2-matrix-' + label + '-tool-call')
          const l = await assemble(harness, agent, tools, sections)
          const lAgain = await assemble(harness, agent, tools, sections)
          const rows = g2RowsFor(sessionId)
          const normal = g2NormalRows(rows)
          const fRow = normal.find((row) => row.keypoint === 'first-assembly')
          const lRow = normal.find((row) => row.keypoint === 'first-after-tool-call')
          const expectedDiagRole = g2DiagnosticRoleOf(role)
          const expectedAnchoredFirst = anchoredBootstrap && (expectedDiagRole === 'main' || expectedDiagRole === 'planner')
          const lNames = Array.isArray(l?.sections) ? l.sections.map((section) => section?.name) : []
          checkTrue('G2 matrix ' + label + ' 真实F/L各一次、无额外成功/skip且phaseLease每阶段一次', normal.length === 2 && fRow !== undefined && lRow !== undefined && g2FailureRows(rows).length === 0 && rows.every((row) => row.event === 'assemble-diag') && query.observes === 2 && query.disposes === 2)
          checkTrue('G2 matrix ' + label + ' 角色preset/A/M与原role语义保持', fRow?.role === expectedDiagRole && lRow?.role === expectedDiagRole && fRow?.bootstrapOn === anchoredBootstrap && lRow?.bootstrapOn === anchoredBootstrap && fRow?.mode === mode && lRow?.mode === mode && fRow?.anchoredFirst === expectedAnchoredFirst && lRow?.anchoredFirst === false && fRow?.phaseLease === 'first' && lRow?.phaseLease === 'later' && (role === 'main' ? agent.session.header.agentPreset === undefined : agent.session.header.agentPreset === G2_ROLE_PRESETS[role]))
          checkTrue('G2 matrix ' + label + ' tools/sections/persona/SDK重复装配等价且native L按原矩阵剥离Cordis', isDeepStrictEqual(g2AssemblySignature(f), g2AssemblySignature(fAgain)) && isDeepStrictEqual(g2AssemblySignature(l), g2AssemblySignature(lAgain)) && (mode !== 'native' || !lNames.includes('tool:cordis')))
          checkTrue('G2 toolsOut 等于实际返回工具数量 ' + label, fRow?.toolsOut === (Array.isArray(f.tools) ? f.tools.length : null) && lRow?.toolsOut === (Array.isArray(l.tools) ? l.tools.length : null))
          matrixRows.push({ label, sessionId, role, anchoredBootstrap, creativeMode, mode, f, l, fRow, lRow })
        }
      }
    }
  }
  checkTrue('G2 matrix 覆盖main/planner/executor/reviewer/probe全部role及A/C/M组合（5×2×2×2）', matrixRows.length === 40)

  const noToolsId = G2_SESSION_PREFIX + 'no-tools'
  const noToolsQuery = { gets: 0, observes: 0, disposes: 0 }
  const noToolsRecorder = makeG2Recorder(g2SchemasFor('native'))
  const noToolsAgent = makeG2Agent(noToolsId, 'main', noToolsRecorder, noToolsQuery)
  const noToolsHarness = makeHarness({ anchoredBootstrap: true, creativeMode: true, ptcRuntime: null })
  await fireAgentCreatedForArm(noToolsHarness, noToolsAgent)
  const noToolsF = await assemble(noToolsHarness, noToolsAgent, undefined, g2SectionsFor('native'))
  g2AppendToolCall(noToolsAgent, 'g2-no-tools-tool-call')
  const noToolsL = await assemble(noToolsHarness, noToolsAgent, undefined, g2SectionsFor('native'))
  const noToolsRows = g2RowsFor(noToolsId)
  checkTrue('G2 无tools真实装配形态仍落F/L且不抛错', g2NormalRows(noToolsRows).length === 2 && g2NormalRows(noToolsRows).map((row) => row.keypoint).sort().join('|') === 'first-after-tool-call|first-assembly' && g2FailureRows(noToolsRows).length === 0 && noToolsF.tools === undefined && noToolsL.tools === undefined && noToolsQuery.observes === 2)
  checkTrue('G2 无tools的persona/sections仍按相位稳定投影', Array.isArray(noToolsF.sections) && Array.isArray(noToolsL.sections) && noToolsF.sections.length > 0 && noToolsL.sections.length > 0)

  const unavailableId = G2_SESSION_PREFIX + 'no-observation'
  const unavailableQuery = { gets: 0, observes: 0, disposes: 0 }
  const unavailableAgent = makeG2Agent(unavailableId, 'main', noToolsRecorder, unavailableQuery)
  const getUnavailable = unavailableAgent.ctx.get
  unavailableAgent.ctx.get = (name) => name === 'sessionQuery' ? undefined : getUnavailable(name)
  await assemble(noToolsHarness, unavailableAgent, undefined, g2SectionsFor('native'))
  checkTrue('G2 缺少会话快照时明确记录 unavailable', g2NormalRows(g2RowsFor(unavailableId))[0]?.phaseLease === 'unavailable')

  const recomposeId = G2_SESSION_PREFIX + 'recompose'
  const recomposeQuery = { gets: 0, observes: 0, disposes: 0 }
  const recomposeRecorder = makeG2Recorder(g2SchemasFor('native'))
  const recomposeAgent = makeG2Agent(recomposeId, 'main', recomposeRecorder, recomposeQuery)
  const recomposeHarness = makeHarness({ anchoredBootstrap: true, creativeMode: false, ptcRuntime: null })
  const recomposeBeforeF = recomposeQuery.observes
  const recomposeF = await assemble(recomposeHarness, recomposeAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  const recomposeAfterF = recomposeQuery.observes
  let recomposeNext = 0
  await runWaterfall(recomposeHarness, 'agent/pre-step', { agent: recomposeAgent }, async () => { recomposeNext += 1; return { kind: 'enter', messages: [] } })
  g2AppendToolCall(recomposeAgent, 'g2-recompose-tool-call')
  const recomposeBeforeL = recomposeQuery.observes
  const recomposeL = await assemble(recomposeHarness, recomposeAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  const recomposeAfterL = recomposeQuery.observes
  const recomposeRows = g2RowsFor(recomposeId)
  const recomposeNormal = g2NormalRows(recomposeRows)
  const recomposeFRow = recomposeNormal.find((row) => row.keypoint === 'first-assembly')
  const recomposeLRow = recomposeNormal.find((row) => row.keypoint === 'first-after-tool-call')
  checkTrue('G2 recompose先装配后补arm仍只落一组F/L且next恰一次', recomposeNormal.length === 2 && recomposeFRow !== undefined && recomposeLRow !== undefined && recomposeNext === 1 && recomposeQuery.observes === recomposeQuery.disposes && g2FailureRows(recomposeRows).length === 0)
  const recomposeUnobserved = (row) => ['anchored-bootstrap', 'cordis-presentation'].every((source) => {
    const state = row?.restrictions?.[source]
    return state !== undefined && state.active === null && state.arm === null && state.release === null && state.skip === null
  })
  const recomposeObserved = (row) => ['anchored-bootstrap', 'cordis-presentation'].every((source) => {
    const state = row?.restrictions?.[source]
    return state !== undefined && state.active !== null && state.arm?.event === 'arm-ok' && state.release === null && state.skip === null
  })
  checkTrue('G2 recompose首次F两source arm/release/skip/active均null、补arm后状态可观测且phaseLease每阶段一次', recomposeAfterF - recomposeBeforeF === 1 && recomposeAfterL - recomposeBeforeL === 1 && recomposeUnobserved(recomposeFRow) && recomposeObserved(recomposeLRow) && recomposeF.tools !== undefined && recomposeL.tools !== undefined)

  const g2FailureKeys = (row) => Object.keys(row).filter((key) => key !== 'ts' && key !== 'sessionId').sort().join('|')
  const g2NativeRestrictable = [...g2AllRestrictableNames(g2SchemasFor('native'))].sort()
  const makeG2FailureFixture = (label, config, recorderOptions) => {
    const sessionId = G2_SESSION_PREFIX + 'failure-' + label
    const query = { gets: 0, observes: 0, disposes: 0 }
    const recorder = makeG2Recorder(g2SchemasFor('native'), recorderOptions)
    const agent = makeG2Agent(sessionId, 'main', recorder, query)
    const harness = makeHarness(config)
    return { sessionId, query, recorder, agent, harness }
  }
  const completeG2FailureFixture = async (fixture) => {
    const f = await assemble(fixture.harness, fixture.agent, g2ToolsFor('native'), g2SectionsFor('native'))
    g2AppendToolCall(fixture.agent, 'g2-failure-' + fixture.sessionId + '-tool-call')
    const l = await assemble(fixture.harness, fixture.agent, g2ToolsFor('native'), g2SectionsFor('native'))
    return { ...fixture, f, l, rows: g2RowsFor(fixture.sessionId) }
  }
  const g2ExactMissingFailure = (row) => row?.event === 'arm-failed'
    && row.source === 'cordis-presentation'
    && row.trigger === 'agent-created'
    && isDeepStrictEqual(row.filter, { deny: ['cordis_inspect'] })
    && row.reason === 'missing-restrictable-names'
    && isDeepStrictEqual(row.missing, ['cordis_inspect'])
    && isDeepStrictEqual(row.restrictable, ['pwsh', 'read'])
    && isDeepStrictEqual(row.deny, ['cordis_inspect'])
    && g2FailureKeys(row) === 'deny|event|filter|missing|reason|restrictable|source|trigger'
  const g2ExactNonFunctionFailure = (row) => row?.event === 'arm-failed'
    && row.source === 'anchored-bootstrap'
    && row.trigger === 'agent-created'
    && isDeepStrictEqual(row.filter, { allow: ['pwsh', 'read'] })
    && isDeepStrictEqual(row.allow, ['pwsh', 'read'])
    && isDeepStrictEqual(row.restrictable, g2NativeRestrictable)
    && row.message === 'restrict returned non-function disposer'
    && g2FailureKeys(row) === 'allow|event|filter|message|restrictable|source|trigger'
  const g2ExactArmThrowFailure = (row) => row?.event === 'arm-failed'
    && row.source === 'anchored-bootstrap'
    && row.trigger === 'agent-created'
    && isDeepStrictEqual(row.filter, { allow: ['pwsh', 'read'] })
    && isDeepStrictEqual(row.allow, ['pwsh', 'read'])
    && isDeepStrictEqual(row.restrictable, g2NativeRestrictable)
    && row.message === 'g2 arm throw'
    && g2FailureKeys(row) === 'allow|event|filter|message|restrictable|source|trigger'
  const assertRepeatedArmFailure = async (label, fixture, exact) => {
    let previousRows = g2RowsFor(fixture.sessionId)
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await fireAgentCreatedForArm(fixture.harness, fixture.agent)
      const currentRows = g2RowsFor(fixture.sessionId)
      const delta = currentRows.slice(previousRows.length)
      checkTrue('G2 ' + label + ' 第' + attempt + '次arm失败即时落一条真实failure原文、未触发F/L配额', delta.length === 1 && exact(delta[0]) && g2FailureRows(currentRows).length === attempt && g2NormalRows(currentRows).length === 0)
      previousRows = currentRows
    }
    const completed = await completeG2FailureFixture(fixture)
    checkTrue('G2 ' + label + ' 三次arm失败均不占正常F/L配额且随后F/L各一条', g2FailureRows(completed.rows).length === 3 && g2NormalRows(completed.rows).length === 2 && completed.query.observes === 2 && completed.query.observes === completed.query.disposes)
    return completed
  }
  const missingFixture = makeG2FailureFixture('missing', { anchoredBootstrap: false, creativeMode: false, ptcRuntime: null }, { restrictableNames: ['read', 'pwsh'] })
  const missing = await assertRepeatedArmFailure('missing', missingFixture, g2ExactMissingFailure)
  const nonFunctionFixture = makeG2FailureFixture('non-function', { anchoredBootstrap: true, creativeMode: true, ptcRuntime: null }, { restrictMode: 'non-function' })
  await assertRepeatedArmFailure('non-function disposer', nonFunctionFixture, g2ExactNonFunctionFailure)
  const armThrowFixture = makeG2FailureFixture('arm-throw', { anchoredBootstrap: true, creativeMode: true, ptcRuntime: null }, { restrictMode: 'throw' })
  await assertRepeatedArmFailure('restrict抛错', armThrowFixture, g2ExactArmThrowFailure)

  const releaseThrow = makeG2FailureFixture('release-throw', { anchoredBootstrap: true, creativeMode: true, ptcRuntime: null }, { restrictMode: 'release-throw' })
  await fireAgentCreatedForArm(releaseThrow.harness, releaseThrow.agent)
  await assemble(releaseThrow.harness, releaseThrow.agent, g2ToolsFor('native'), g2SectionsFor('native'))
  g2AppendToolCall(releaseThrow.agent, 'g2-release-throw-release-tool-call')
  const releaseRowsBefore = g2RowsFor(releaseThrow.sessionId)
  let releaseNext = 0
  const releaseResult = preExecute(releaseThrow.harness, releaseThrow.agent, 'read', { file_path: 'g2-release-throw' }, undefined, () => { releaseNext += 1 })
  const releaseRowsImmediate = g2RowsFor(releaseThrow.sessionId)
  const releaseDelta = releaseRowsImmediate.slice(releaseRowsBefore.length)
  const releaseFailure = releaseDelta.find((row) => row.event === 'release-failed')
  checkTrue('G2 release抛错动作后立即核对完整真实failure结构且不提前产生L', releaseDelta.length === 1 && releaseFailure?.event === 'release-failed' && releaseFailure.source === 'anchored-bootstrap' && releaseFailure.trigger === 'release' && isDeepStrictEqual(releaseFailure.filter, { allow: ['pwsh', 'read'] }) && !Object.prototype.hasOwnProperty.call(releaseFailure, 'allow') && releaseFailure.message === 'g2 release throw' && g2FailureKeys(releaseFailure) === 'event|filter|message|source|trigger' && releaseResult.kind === 'allow' && releaseNext === 1 && g2NormalRows(releaseRowsImmediate).length === 1)
  await assemble(releaseThrow.harness, releaseThrow.agent, g2ToolsFor('native'), g2SectionsFor('native'))
  const releaseRows = g2RowsFor(releaseThrow.sessionId)
  checkTrue('G2 release失败不占F/L配额且后续L仍恰一条', g2FailureRows(releaseRows).length === 1 && g2NormalRows(releaseRows).length === 2 && releaseThrow.recorder.calls.released === 1 && releaseThrow.query.observes === 2 && releaseThrow.query.observes === releaseThrow.query.disposes)

  const emptyFixture = makeG2FailureFixture('empty', { anchoredBootstrap: true, creativeMode: true, ptcRuntime: null }, { restrictableNames: ['write'] })
  await fireAgentCreatedForArm(emptyFixture.harness, emptyFixture.agent)
  const empty = await completeG2FailureFixture(emptyFixture)
  const emptyFRow = g2NormalRows(empty.rows).find((row) => row.keypoint === 'first-assembly')
  checkTrue('G2 empty allow仅在摘要呈skip-empty-allow、不写失败行且不占F/L配额', empty.recorder.calls.restrict.length === 0 && emptyFRow?.restrictions?.['anchored-bootstrap']?.skip?.event === 'skip-empty-allow' && g2FailureRows(empty.rows).length === 0 && g2NormalRows(empty.rows).length === 2 && empty.query.observes === 2)

  const skipNoRestrictFixture = makeG2FailureFixture('skip-no-restrict', { anchoredBootstrap: true, creativeMode: true, ptcRuntime: null }, { noRestrict: true })
  await fireAgentCreatedForArm(skipNoRestrictFixture.harness, skipNoRestrictFixture.agent)
  const skipNoRestrict = await completeG2FailureFixture(skipNoRestrictFixture)
  const skipFRow = g2NormalRows(skipNoRestrict.rows).find((row) => row.keypoint === 'first-assembly')
  checkTrue('G2 skip-no-restrict只呈摘要降级、不伪造失败行且不占F/L配额', skipNoRestrict.recorder.calls.restrict.length === 0 && skipFRow?.restrictions?.['anchored-bootstrap']?.skip?.event === 'skip-no-restrict' && g2FailureRows(skipNoRestrict.rows).length === 0 && g2NormalRows(skipNoRestrict.rows).length === 2 && skipNoRestrict.query.observes === 2)

  const appendFailureId = G2_SESSION_PREFIX + 'append-retry'
  const appendFailureQuery = { gets: 0, observes: 0, disposes: 0 }
  const appendFailureRecorder = makeG2Recorder(g2SchemasFor('native'))
  const appendFailureAgent = makeG2Agent(appendFailureId, 'main', appendFailureRecorder, appendFailureQuery)
  const appendFailureHarness = makeHarness({ anchoredBootstrap: true, creativeMode: true, ptcRuntime: null })
  const nodeFs = createRequire(import.meta.url)('node:fs')
  const nodeModule = await import('node:module')
  const originalAppendFileSync = nodeFs.appendFileSync
  const fixturePath = G2_DIAG_FILE.replaceAll('\\', '/')
  let blockedFixtureWrites = 0
  nodeFs.appendFileSync = (target, ...args) => {
    if (String(target).replaceAll('\\', '/') === fixturePath) {
      blockedFixtureWrites += 1
      throw new Error('g2 fixture append blocked')
    }
    return originalAppendFileSync(target, ...args)
  }
  nodeModule.syncBuiltinESMExports()
  let appendFailedAssembly
  try {
    appendFailedAssembly = await assemble(appendFailureHarness, appendFailureAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  } finally {
    nodeFs.appendFileSync = originalAppendFileSync
    nodeModule.syncBuiltinESMExports()
  }
  const appendRetryAssembly = await assemble(appendFailureHarness, appendFailureAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  g2AppendToolCall(appendFailureAgent, 'g2-append-retry-tool-call')
  await assemble(appendFailureHarness, appendFailureAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  const appendRows = g2RowsFor(appendFailureId)
  checkTrue('G2 仅拦fixture目标的append失败不使装配失败且恢复后可重试', appendFailedAssembly !== undefined && appendRetryAssembly !== undefined && blockedFixtureWrites === 1 && g2NormalRows(appendRows).length === 2 && g2NormalRows(appendRows).map((row) => row.keypoint).sort().join('|') === 'first-after-tool-call|first-assembly' && g2FailureRows(appendRows).length === 0)
  checkTrue('G2 append失败不吞配额：失败F、补写F、首次L各取快照、恢复行与业务投影可对拍', appendFailureQuery.observes === 3 && appendFailureQuery.disposes === 3 && isDeepStrictEqual(g2AssemblySignature(appendRetryAssembly), g2AssemblySignature(appendFailedAssembly)) && g2AssemblySignature(appendFailedAssembly).sections !== null)

  const appendFalseId = G2_SESSION_PREFIX + 'append-false'
  const appendFalseQuery = { gets: 0, observes: 0, disposes: 0 }
  const appendFalseRecorder = makeG2Recorder(g2SchemasFor('native'))
  const appendFalseAgent = makeG2Agent(appendFalseId, 'main', appendFalseRecorder, appendFalseQuery)
  const appendFalseHarness = makeHarness({ anchoredBootstrap: true, creativeMode: true, ptcRuntime: null })
  const fixtureLogParent = join(ROUTE_FIXTURE.home, 'logs', 'dsh-extra-plan')
  const originalMkdirSyncForFalse = nodeFs.mkdirSync
  const originalAppendFileSyncForFalse = nodeFs.appendFileSync
  let blockedFixtureMkdirs = 0
  let appendCallsWhileMkdirBlocked = 0
  const falseFixturePath = G2_DIAG_FILE.replaceAll('\\', '/')
  nodeFs.mkdirSync = (target, ...args) => {
    if (String(target).replaceAll('\\', '/') === fixtureLogParent.replaceAll('\\', '/')) {
      blockedFixtureMkdirs += 1
      throw new Error('g2 fixture mkdir blocked')
    }
    return originalMkdirSyncForFalse(target, ...args)
  }
  nodeFs.appendFileSync = (target, ...args) => {
    if (String(target).replaceAll('\\', '/') === falseFixturePath) appendCallsWhileMkdirBlocked += 1
    return originalAppendFileSyncForFalse(target, ...args)
  }
  nodeModule.syncBuiltinESMExports()
  let appendFalseAssembly
  try {
    appendFalseAssembly = await assemble(appendFalseHarness, appendFalseAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  } finally {
    nodeFs.mkdirSync = originalMkdirSyncForFalse
    nodeFs.appendFileSync = originalAppendFileSyncForFalse
    nodeModule.syncBuiltinESMExports()
  }
  const appendFalseRowsAfterBlocked = g2RowsFor(appendFalseId)
  const appendFalseRetry = await assemble(appendFalseHarness, appendFalseAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  g2AppendToolCall(appendFalseAgent, 'g2-append-false-tool-call')
  await assemble(appendFalseHarness, appendFalseAgent, g2ToolsFor('native'), g2SectionsFor('native'))
  const appendFalseRows = g2RowsFor(appendFalseId)
  checkTrue('G2 prepareDiagnosticPath返回false路径仅阻断fixture父目录：装配成功、appendFileSync未调用且恢复后可重试', appendFalseAssembly !== undefined && blockedFixtureMkdirs === 1 && appendCallsWhileMkdirBlocked === 0 && g2NormalRows(appendFalseRowsAfterBlocked).length === 0 && g2FailureRows(appendFalseRows).length === 0 && g2NormalRows(appendFalseRows).length === 2 && g2NormalRows(appendFalseRows).map((row) => row.keypoint).sort().join('|') === 'first-after-tool-call|first-assembly')
  checkTrue('G2 prepareDiagnosticPath false不吞配额：失败F、补写F、首次L各取快照、恢复F投影可对拍', appendFalseQuery.observes === 3 && appendFalseQuery.disposes === 3 && isDeepStrictEqual(g2AssemblySignature(appendFalseAssembly), g2AssemblySignature(appendFalseRetry)) && g2AssemblySignature(appendFalseAssembly).sections !== null)
}


// ── ⑤ 探查子代理（subagent_probe）行为断言：工具面拒/放行（write、pwsh 只读、pwsh 包裹写、save_probe）
// ── + 主会话闸门判定（route 的 none/main/executor/plan 四态、purpose 与 clarify 闸门）+ 无参 subagent_probe 放行与等价补记
// ── + 待认领计数。本段不主张「任意路由状态放行」。 ──
// 事件构造辅助：user/message + extra_plan_gate 的结构化调用与返回（gate 取 route/purpose/clarify 三值）
const umE = () => ({ type: 'user/message', data: { source: { kind: 'user' } } })
const callE = (name, cid, argumentsStr = '{}') => ({ type: 'tool/call', data: { name, callId: cid, arguments: argumentsStr } })
const okE = (cid, text) => ({ type: 'tool/result', data: { message: { toolCallId: cid, isError: false, content: [{ type: 'text', text }] } } })
const mainWithEvents = (events) => ({ session: { header: { id: 'main-1', cwd: 'C:/work' }, snapshotEvents: () => events }, options: {}, ctx: undefined })
// 闸门词值 → route 枚举：route 分支结果的 routeLabel 取本次 apply 的同一份 gateRuntime 词表
const ROUTE_LABEL = Object.freeze({ main: gateRuntime.words.routeMain, executor: gateRuntime.words.routeExecutor, plan: gateRuntime.words.routePlan, none: gateRuntime.words.routeDisagree })
const gateJson = (value) => JSON.stringify(value)
// 结构化结果：route 分支（gate/route/routeLabel/purpose=null/note/noteLabel/outcome）
const routeGateValue = (route, note = '') => ({ gate: 'route', route, routeLabel: ROUTE_LABEL[route], purpose: null, note, noteLabel: '其他说明', outcome: 'answered' })
const purposeGateValue = (purpose) => ({ gate: 'purpose', purpose, purposeLabel: purpose === 'refine' ? gateRuntime.words.purposeRefine : gateRuntime.words.purposeRedo, outcome: 'answered' })
const clarifyGateValue = () => ({ gate: 'clarify', answers: [{ id: 'q1', selected: ['方案A'] }], outcome: 'answered' })
const outcomeGateValue = (gate, outcome) => (outcome === 'channel-error' ? { gate, outcome, error: { code: 'NO_PROVIDER' } } : { gate, outcome })
// 直呼一对事件：[tool/call（arguments 含 gate）+ tool/result（结构化 JSON 文本）]
const gateCallE = (gate, cid, extra = {}) => callE('extra_plan_gate', cid, gateJson({ gate, ...extra }))
const gatePairE = (gate, cid, value) => [gateCallE(gate, cid), okE(cid, gateJson(value))]
const routeGateE = (route, cid) => gatePairE('route', cid, routeGateValue(route))
const purposeGateE = (purpose, cid) => gatePairE('purpose', cid, purposeGateValue(purpose))
const clarifyGateE = (cid) => gatePairE('clarify', cid, clarifyGateValue())
const cancelledGateE = (gate, cid) => gatePairE(gate, cid, outcomeGateValue(gate, 'cancelled'))
const channelErrorGateE = (gate, cid) => gatePairE(gate, cid, outcomeGateValue(gate, 'channel-error'))
const askQuestionsE = { questions: [{ id: 'q1', options: [{ label: '主会话探查' }, { label: '探查者探查' }] }] }
{
  // 预算值单点定义；提醒语期望值按 planner-budget 口径派生（剩余 = 预算 − 已配对成功调用数）。
  const concurrentExploreBudget = 10
  const concurrentHarness = makeHarness({ anchoredBootstrap: false, exploreBudget: concurrentExploreBudget })
  const plannerAEvents = [DESC, umE(), ...Array.from({ length: 8 }, (_, i) => [callE('read', 'pa-' + i), okE('pa-' + i, 'ok')]).flat()]
  const plannerBEvents = [DESC, umE()]
  // pre-step 预算提醒走 sessionQuery 租约（lib/agent-session.js observeSessionLeaseOf）：
  // mock agent 补一个最小租约服务，租约契约 = { events, [Symbol.dispose]() }（宿主 SessionObservation 同形）。
  const sessionQueryCtx = (events) => ({
    get: (name) => (name === 'sessionQuery'
      ? { observeSession: () => ({ events, [Symbol.dispose]() {} }) }
      : undefined),
  })
  const plannerA = { ...childAgent('planner-A', PLANNER_PRESET, () => plannerAEvents), options: { model: 'deepseek-v4-pro' }, ctx: sessionQueryCtx(plannerAEvents) }
  const plannerB = { ...childAgent('planner-B', PLANNER_PRESET, () => plannerBEvents), options: { model: 'deepseek-v4-pro' }, ctx: sessionQueryCtx(plannerBEvents) }
  const makeDeferred = () => { let resolve; const promise = new Promise((done) => { resolve = done }); return { promise, resolve } }
  const gateA = makeDeferred()
  const gateB = makeDeferred()
  const decision = { kind: 'enter', messages: [{ source: { kind: 'user-message' }, content: [{ type: 'text', text: 'task' }] }] }
  const pendingA = runWaterfall(concurrentHarness, 'agent/pre-step', { agent: plannerA }, () => gateA.promise)
  const pendingB = runWaterfall(concurrentHarness, 'agent/pre-step', { agent: plannerB }, () => gateB.promise)
  gateB.resolve(decision)
  const resultB = await pendingB
  gateA.resolve(decision)
  const resultA = await pendingA
  const concurrentUsedCalls = decisions.toolCallsSinceUser(plannerAEvents, decisions.FREE_TOOLS)
  const expectedReminder = decisions.budgetReminderText(concurrentExploreBudget - concurrentUsedCalls, concurrentExploreBudget, decisions.BUDGET_REMINDER_THRESHOLD)
  const hasReminder = (result) => expectedReminder !== '' && result.messages.some((message) => JSON.stringify(message).includes(expectedReminder))
  checkTrue('CG8 两个 Agent deferred next 交错时各自读取预算与 suffix，不共享 apply 级 Agent', hasReminder(resultA) && !hasReminder(resultB))
}


// route=main 态：路线确认为「主会话执行」（主会话直做）；none 态：无事件；plan 态：路线已确认、目的未定（clarify 已答但不置位 clarified）
const mainRouteMain = mainWithEvents([umE(), ...routeGateE('main', 'a1')])
const noneMain = mainWithEvents([])
const planMain = mainWithEvents([umE(), ...routeGateE('plan', 'a1'), ...clarifyGateE('a2')]) // 目的未定前置态夹具（R70/R81/T3-4 依赖 purpose=none）
// planPurposeMain：route→purpose→clarify 三锚点齐备（目的闸门位于澄清闸门之前）
const planPurposeMain = mainWithEvents([umE(), ...routeGateE('plan', 'a1'), ...purposeGateE('refine', 'a2'), ...clarifyGateE('a3')])
// executorRouteMain：路线确认为执行者（主会话不直做，执行类委派放行）
const executorRouteMain = mainWithEvents([umE(), ...routeGateE('executor', 'a1')])
// gateChannelErrorMain：route 闸门提问通道故障（channel-error 不推进状态）
const gateChannelErrorMain = mainWithEvents([umE(), ...channelErrorGateE('route', 'a1')])

// 闸门工具（extra_plan_gate）在 route/purpose/clarify 三类 gate 上一律放行：路线/目的/澄清判定已内置到工具与状态机。
r = preExecute(harness, noneMain, 'extra_plan_gate', { gate: 'route' })
checkTrue('R18a 主会话 none 态 extra_plan_gate(gate=route) → allow', r.kind === 'allow')
r = preExecute(harness, mainRouteMain, 'extra_plan_gate', { gate: 'route' })
checkTrue('R18b 主会话 main 态 extra_plan_gate(gate=route)（重选路线）→ allow', r.kind === 'allow')
r = preExecute(harness, planMain, 'extra_plan_gate', { gate: 'purpose' })
checkTrue('R18c 主会话 plan 态 extra_plan_gate(gate=purpose) → allow', r.kind === 'allow')
r = preExecute(harness, planPurposeMain, 'extra_plan_gate', { gate: 'clarify', questions: askQuestionsE.questions })
checkTrue('R18d 主会话三锚点齐备 extra_plan_gate(gate=clarify) → allow', r.kind === 'allow')
r = preExecute(harness, noneMain, 'ask_user_question', askQuestionsE)
checkTrue('R18e 主会话 none 态普通 ask_user_question → allow（闸门选项改由 extra_plan_gate 生成，旧前置拒退场）', r.kind === 'allow')
r = preExecute(harness, executorRouteMain, 'extra_plan_gate', { gate: 'route' })
checkTrue('R18f 主会话 executor 态 extra_plan_gate(gate=route) → allow', r.kind === 'allow')
r = preExecute(harness, gateChannelErrorMain, 'extra_plan_gate', { gate: 'route' })
checkTrue('R18g 通道故障（channel-error）后 extra_plan_gate → 仍 allow（不形成死锁）', r.kind === 'allow')

// R18：主会话所有已识别写入只认 main；以下只调用插件监听器，next 是无副作用 spy。
const writeGateRoutes = ['main', 'executor', 'plan', 'none']
for (const route of writeGateRoutes) {
  const agent = mainWithEvents([umE(), ...routeGateE(route, 'wg-' + route)])
  const expectedKind = route === 'main' ? 'allow' : 'deny'
  r = preExecute(harness, agent, 'write', { file_path: 'x', content: '1' })
  checkTrue('R18h route=' + route + ' write → ' + expectedKind + '，deny 拒句不含 sandbox_permissions 越界指引', r.kind === expectedKind && (expectedKind === 'allow' || !String(r.reason).includes('sandbox_permissions')))
  r = preExecute(harness, agent, 'edit', { file_path: 'x', old_string: 'a', new_string: 'b' })
  checkTrue('R18i route=' + route + ' edit → ' + expectedKind + '，deny 拒句不含 sandbox_permissions 越界指引', r.kind === expectedKind && (expectedKind === 'allow' || !String(r.reason).includes('sandbox_permissions')))
  for (const [shell, command, readOnly] of [['pwsh', 'New-Item x.txt', 'Get-Location'], ['bash', 'mkdir x', 'pwd']]) {
    for (const [shape, metadata] of [['未给', {}], ['字符串', { sandbox_permissions: 'fixture-mode' }], ['非字符串', { sandbox_permissions: true }]]) {
      const args = { command, ...metadata }
      const shapes = [
        ['直呼', shell, args, undefined],
        ['普通组成员', 'run_code', { code: 'await tools.' + shell + '(' + JSON.stringify(args) + ')', description: 'mock shell' }, undefined],
        ['合成实际成员', shell, args, { parent: Symbol('r18-shell') }],
      ]
      for (const [path, name, params, extras] of shapes) {
        let nextCalls = 0
        const result = preExecute(harness, agent, name, params, extras, () => { nextCalls += 1 })
        const reason = result.reason ?? ''
        const rejectedCorrectly = expectedKind === 'allow' || (reason.includes(decisions.routeDenyReason(shell, { route }, gateRuntime)) && reason.includes('触发依据：' + shell) && !reason.includes('sandbox_permissions'))
        checkTrue('R18j ' + [route, shell, shape, path].join('/') + ' 单一写路线与 next', result.kind === expectedKind && nextCalls === Number(expectedKind === 'allow') && rejectedCorrectly)
      }
    }
    checkTrue('R18j ' + route + ' ' + shell + ' 只读命令不受写路线限制', preExecute(harness, agent, shell, { command: readOnly }).kind === 'allow')
  }
  r = preExecute(harness, agent, 'subagent', { task: '执行' })
  const expectedDelegateKind = route === 'executor' ? 'allow' : 'deny'
  checkTrue('R18k route=' + route + ' subagent 委派 → ' + expectedDelegateKind, r.kind === expectedDelegateKind)
}


r = preExecute(harness, mainRouteMain, 'subagent_probe', {})
// 委派工具参数表无后台标志，缺省参数即放行（后台约束在宿主层）。
checkTrue('R19 主会话 main 态 subagent_probe(无后台参数) → 放行（后台闸门已上移宿主层）', r.kind === 'allow')
// 待认领计数等价补记：原 R18/R20/R21 三次后台参数放行各挂 1 个待认领计数（供 C1/C2/C2b 认领，见 C1 区注释），随旧参数删除；此处补两次与 R19 同形的无参放行，维持 main-1 待认领计数=3（C1 消费 1、C2 不消费、C2b 仍可认领）。这两次调用的返回值不被读取，作用是维持 main-1 待认领计数为 3，供 C1、C2、C2b 消费。
r = preExecute(harness, mainRouteMain, 'subagent_probe', {})
r = preExecute(harness, mainRouteMain, 'subagent_probe', {})

// probe 子会话（parentSession=main-1，真实工具集含 save_probe）：write → probe 文案 deny；
// pwsh 只读 → 放行；save_probe → 放行（child 分支不拦）
const probeAgent = childAgent('probe-1', 'extra-plan-prober', [], { parentSession: 'main-1' })
probeAgent.ctx = { get: (n) => (n === 'tools' ? makeToolsServiceMock([{ name: 'read' }, { name: 'glob' }, { name: 'grep' }, { name: 'pwsh' }, { name: 'save_probe' }]).service : undefined) }
await assemble(harness, probeAgent, [{ name: 'read' }, { name: 'glob' }, { name: 'grep' }, { name: 'pwsh' }, { name: 'save_probe' }])
r = preExecute(harness, probeAgent, 'write', {})
checkTrue('R15 probe 会话 write → deny 且文案含「探查者只读」', r.kind === 'deny' && String(r.reason).includes('探查者只读'))
r = preExecute(harness, probeAgent, 'pwsh', { command: 'Get-ChildItem' })
checkTrue('R16 probe 会话 pwsh 只读 → 放行', r.kind === 'allow')
r = preExecute(harness, probeAgent, 'pwsh', { command: 'cmd.exe /C "del x.txt"' })
checkTrue('R16a probe 会话 pwsh cmd.exe /C 写 → deny', r.kind === 'deny' && String(r.reason).includes('探查者只读'))
r = preExecute(harness, probeAgent, 'save_probe', { fileMap: [], focusAreas: [], exclusions: [], background: [] })
checkTrue('R17 probe 会话 save_probe → 放行', r.kind === 'allow')

const g3RunCreated = async (listeners, agent) => {
  const entry = listeners['agent/created']
  if (entry === undefined || entry.length === 0) throw new Error('agent/created 监听器未注册')
  for (const listener of entry) await listener({ agent, source: 'startup' })
}
const g3RoleCases = [
  ['executor', 'extra-plan-executor', 'workspace-write'],
  ['planner', 'extra-plan-planner', 'read-only'],
  ['reviewer', 'extra-plan-reviewer', 'workspace-write'],
  ['prober', 'extra-plan-prober', 'read-only'],
]
const g3RoleHarness = makeHarness({ anchoredBootstrap: false })
const g3MainSnapshot = mainAgent.session.snapshotEvents()
const g3OtherChild = childAgent('g3-other-child')
const g3OtherChildSnapshot = g3OtherChild.session.snapshotEvents()
for (const [roleName, preset, expectedMode] of g3RoleCases) {
  const firstPreStepAgent = childAgent('g3-first-pre-step-' + roleName, preset)
  const firstPreStepBefore = firstPreStepAgent.session.snapshotEvents()
  let firstPreStepNextCalls = 0
  let firstPreStepNextSnapshot = null
  const firstPreStepResult = await runWaterfall(g3RoleHarness, 'agent/pre-step', { agent: firstPreStepAgent }, async () => {
    firstPreStepNextCalls += 1
    firstPreStepNextSnapshot = firstPreStepAgent.session.snapshotEvents()
    return { kind: 'enter', messages: [] }
  })
  const firstPreStepModes = firstPreStepAgent.session.snapshotEvents().filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode')
  checkTrue('M10 ' + roleName + ' 未created首次pre-step直接绑定mode=' + expectedMode + '且next=1', firstPreStepBefore.length === 0 && firstPreStepResult !== null && firstPreStepResult.kind === 'enter' && firstPreStepNextCalls === 1 && firstPreStepNextSnapshot !== null && firstPreStepNextSnapshot.some((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode' && event.data.mode === expectedMode && event.data.source === 'delegation') && firstPreStepModes.length === 1 && firstPreStepModes[0].data.mode === expectedMode && firstPreStepModes[0].data.source === 'delegation')

  const firstPreExecuteAgent = childAgent('g3-first-pre-execute-' + roleName, preset)
  const firstPreExecuteBefore = firstPreExecuteAgent.session.snapshotEvents()
  let firstPreExecuteNextCalls = 0
  let firstPreExecuteNextSnapshot = null
  const firstPreExecuteResult = preExecute(g3RoleHarness, firstPreExecuteAgent, 'read', {}, undefined, () => { firstPreExecuteNextCalls += 1; firstPreExecuteNextSnapshot = firstPreExecuteAgent.session.snapshotEvents(); return { kind: 'allow' } })
  const firstPreExecuteModes = firstPreExecuteAgent.session.snapshotEvents().filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode')
  checkTrue('M10 ' + roleName + ' 未created/pre-step首次pre-execute直接绑定mode=' + expectedMode + '且原read gate/next保持', firstPreExecuteBefore.length === 0 && firstPreExecuteResult.kind === 'allow' && firstPreExecuteNextCalls === 1 && firstPreExecuteNextSnapshot !== null && firstPreExecuteNextSnapshot.some((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode' && event.data.mode === expectedMode && event.data.source === 'delegation') && firstPreExecuteModes.length === 1 && firstPreExecuteModes[0].data.mode === expectedMode && firstPreExecuteModes[0].data.source === 'delegation')

  const agent = childAgent('g3-mode-' + roleName, preset)
  const before = agent.session.snapshotEvents()
  await g3RunCreated(g3RoleHarness, agent)
  const afterCreated = agent.session.snapshotEvents()
  const createdModes = afterCreated.filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode')
  let nextCalls = 0
  let nextSnapshot = null
  await runWaterfall(g3RoleHarness, 'agent/pre-step', { agent }, async () => {
    nextCalls += 1
    nextSnapshot = agent.session.snapshotEvents()
    return { kind: 'enter', messages: [] }
  })
  const afterStep = agent.session.snapshotEvents()
  const stepModeCount = afterStep.filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode').length
  let repeatNextCalls = 0
  await runWaterfall(g3RoleHarness, 'agent/pre-step', { agent }, async () => { repeatNextCalls += 1; return { kind: 'enter', messages: [] } })
  const afterRepeat = agent.session.snapshotEvents()
  const repeatModeCount = afterRepeat.filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode').length
  let executeNextCalls = 0
  const executeResult = preExecute(g3RoleHarness, agent, 'read', {}, undefined, () => { executeNextCalls += 1; return { kind: 'allow' } })
  const afterExecute = agent.session.snapshotEvents()
  const executeModes = afterExecute.filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode')
  checkTrue('M10 ' + roleName + ' created→pre-step 前 mode=' + expectedMode + ' 且next前已绑定', before.length === 0 && createdModes.length === 1 && createdModes[0].data.mode === expectedMode && createdModes[0].data.source === 'delegation' && nextSnapshot !== null && nextSnapshot.some((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode' && event.data.mode === expectedMode) && nextCalls === 1 && stepModeCount === 1)
  checkTrue('M10 ' + roleName + ' 重复pre-step/pre-execute幂等且本session append仅一次', repeatNextCalls === 1 && repeatModeCount === 1 && executeResult.kind === 'allow' && executeNextCalls === 1 && executeModes.length === 1 && executeModes[0].data.mode === expectedMode)
  checkTrue('M10 ' + roleName + ' 非目标主/另一child快照不变', isDeepStrictEqual(mainAgent.session.snapshotEvents(), g3MainSnapshot) && isDeepStrictEqual(g3OtherChild.session.snapshotEvents(), g3OtherChildSnapshot))
}

const g3ReviewerSchemas = [{ name: 'read' }, { name: 'glob' }, { name: 'grep' }, { name: 'pwsh' }]
const g3ReviewerBaseline = childAgent('g3-reviewer-baseline', 'extra-plan-unknown')
await assemble(g3RoleHarness, g3ReviewerBaseline, g3ReviewerSchemas)
const g3ReviewerMode = childAgent('g3-reviewer-workspace', 'extra-plan-reviewer')
await assemble(g3RoleHarness, g3ReviewerMode, g3ReviewerSchemas)
await g3RunCreated(g3RoleHarness, g3ReviewerMode)
const g3ReviewerModeEvents = g3ReviewerMode.session.snapshotEvents().filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode')
const g3ReviewerGateCases = [
  ['write', {}, '模型write'],
  ['edit', {}, '模型edit'],
  ['pwsh', { command: 'New-Item g3-reviewer.txt' }, 'shell mutation'],
  ['send_message', { agent: 'parent', message: 'hi' }, 'control'],
  ['run_code', { code: "await tools.send_message({ agent: 'parent', message: 'hi' })", description: 'reviewer control member' }, 'run_code member'],
]
const g3RunGateCase = (agent, name, argumentsObj) => {
  let nextCount = 0
  const result = preExecute(g3RoleHarness, agent, name, argumentsObj, undefined, () => { nextCount += 1; return { kind: 'allow' } })
  return { result, nextCount }
}
for (const [name, argumentsObj, label] of g3ReviewerGateCases) {
  const baseline = g3RunGateCase(g3ReviewerBaseline, name, argumentsObj)
  const reviewerResult = g3RunGateCase(g3ReviewerMode, name, argumentsObj)
  checkTrue('M10 reviewer mode=workspace-write 仍拒绝' + label + '、next=0且原reason不变', baseline.result.kind === 'deny' && reviewerResult.result.kind === 'deny' && baseline.nextCount === 0 && reviewerResult.nextCount === 0 && String(reviewerResult.result.reason) === String(baseline.result.reason))
}
checkTrue('M10 reviewer workspace-write mode事件来自独立session且仅一次', g3ReviewerModeEvents.length === 1 && g3ReviewerModeEvents[0].data.mode === 'workspace-write' && g3ReviewerModeEvents[0].data.source === 'delegation')

// ── ⑤b 真实工具集判定（方案B：ptc 折叠误判修复；T1-T8） ──────────────────
// 子代理夹具工厂：目录与真实工具集（宿主 registrations.getAll(scope)）双信号；工具集不可得时回落目录判定。
const childWithSchemas = (id, schemas) => ({
  session: {
    header: { id, origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', cwd: 'C:/work', agentPreset: 'extra-plan-executor' },
    snapshotEvents: () => [],
    append: () => {},
  },
  options: {},
  ctx: { get: (n) => (n === 'tools' ? makeToolsServiceMock(schemas).service : undefined) },
})
// T1 折叠+executor：目录 [run_code]、真实工具集含 write/edit → write 放行（防回归 R39 语义：执行者在折叠目录可写）
{
  const t1 = childWithSchemas('t-exec-1', [{ name: 'read' }, { name: 'write' }, { name: 'edit' }])
  await assemble(harness, t1, [{ name: 'run_code' }])
  r = preExecute(harness, t1, 'write', {})
  checkTrue('T1 折叠+executor（schemas 含 write/edit）write → 放行（误判修复）', r.kind === 'allow')
}
// T2 折叠+probe：目录 [run_code]、真实工具集无写含 save_probe → write deny 且文案含「探查者只读」
{
  const t2 = childWithSchemas('t-probe-1', [{ name: 'read' }, { name: 'glob' }, { name: 'save_probe' }])
  await assemble(harness, t2, [{ name: 'run_code' }])
  r = preExecute(harness, t2, 'write', {})
  checkTrue('T2 折叠+probe（无写含 save_probe）write → deny 且含「探查者只读」', r.kind === 'deny' && String(r.reason).includes('探查者只读'))
}
// T3 折叠+reviewer：目录 [run_code]、真实工具集无写无 save_probe → write deny 且文案含「验收复核者只读」
{
  const t3 = childWithSchemas('t-review-1', [{ name: 'read' }, { name: 'glob' }])
  await assemble(harness, t3, [{ name: 'run_code' }])
  r = preExecute(harness, t3, 'write', {})
  checkTrue('T3 折叠+reviewer（无写无 save_probe）write → deny 且含「验收复核者只读」', r.kind === 'deny' && String(r.reason).includes('验收复核者只读'))
}
// T4 非折叠+executor：目录含 write、真实工具集含 write → write 放行
{
  const t4 = childWithSchemas('t-exec-2', [{ name: 'read' }, { name: 'write' }])
  await assemble(harness, t4, [{ name: 'read' }, { name: 'write' }])
  r = preExecute(harness, t4, 'write', {})
  checkTrue('T4 非折叠+executor（schemas 含 write）write → 放行', r.kind === 'allow')
}
// T5 非折叠+probe：目录无写、真实工具集无写含 save_probe → write deny 且文案含「探查者只读」
{
  const t5 = childWithSchemas('t-probe-2', [{ name: 'read' }, { name: 'save_probe' }])
  await assemble(harness, t5, [{ name: 'read' }, { name: 'glob' }])
  r = preExecute(harness, t5, 'write', {})
  checkTrue('T5 非折叠+probe（无写含 save_probe）write → deny 且含「探查者只读」', r.kind === 'deny' && String(r.reason).includes('探查者只读'))
}
// T6 非折叠+reviewer：目录无写、真实工具集无写 → write deny 且文案含「验收复核者只读」
{
  const t6 = childWithSchemas('t-review-2', [{ name: 'read' }, { name: 'glob' }])
  await assemble(harness, t6, [{ name: 'read' }, { name: 'glob' }])
  r = preExecute(harness, t6, 'write', {})
  checkTrue('T6 非折叠+reviewer（无写）write → deny 且含「验收复核者只读」', r.kind === 'deny' && String(r.reason).includes('验收复核者只读'))
}
// T7 折叠+schemas 不可得（ctx: undefined）：目录 [run_code] → write 放行（回落 fail-open，同 R25）
{
  const t7 = childAgent('t-fresh-1')
  await assemble(harness, t7, [{ name: 'run_code' }])
  r = preExecute(harness, t7, 'write', {})
  checkTrue('T7 折叠+schemas 不可得 write → 放行（回落 fail-open）', r.kind === 'allow')
}
// T8 非折叠无写目录+schemas 不可得：目录 [read] → write deny 且含「验收复核者只读」（回落目录判定，同 R26）
{
  const t8 = childAgent('t-fresh-2')
  await assemble(harness, t8, [{ name: 'read' }])
  r = preExecute(harness, t8, 'write', {})
  checkTrue('T8 非折叠无写目录+schemas 不可得 write → deny 且含「验收复核者只读」（回落目录判定）', r.kind === 'deny' && String(r.reason).includes('验收复核者只读'))
}

// ── ⑤c 认领（放行→待认领计数→probe 子会话名字集含 save_probe；C1-C3） ──
// 0.3.0：认领不再产生 per-agent 注册（register(tool, { when }) 与 per-agent register 均随 G1 删除），
// 效果是「该 agent 的名字集里多一个 save_probe」。名字集由插件自建 subset 承载，而 subset 在 apply 顶层经
// 宿主 tools.include 收编 —— 用例从 harness.includedSubsets 取回被收编的 subset，再按 agent 取 getAll(agent)，
// 这样 inherited 通路（subset + include + set）才真正被执行（历史盲区：mock 无 include 时该通路恒不执行）。
// 子代理夹具带一条 tool/call：C1–C3 夹具仍处 L 相，认领在 L 相生效；本次判据修正只影响 F 首请求的插件工具可见性（不再称 toolNamesFor 在引导期恒返回空名字集）。
const claimChild = (id, parentSession, tools, preset) => ({
  session: {
    header: { id, origin: 'subagent', delegationDepth: 1, parentSession, cwd: 'C:/work', ...(preset === undefined ? {} : { agentPreset: preset }) },
    snapshotEvents: () => [{ type: 'tool/call', data: { name: 'read', callId: 'claim-' + id } }],
    append: () => {},
  },
  options: {},
  ctx: { get: (n) => (n === 'tools' ? tools : undefined) },
})
// 被 include 收编的 subset 给出的名字集（getAll(agent) 即该 agent 被 set 过的定义）
const includedSubsetNamesOf = (agent) => {
  const subset = Array.isArray(harness.includedSubsets) ? harness.includedSubsets[0] : undefined
  if (subset === undefined || typeof subset.getAll !== 'function') return []
  const list = subset.getAll(agent)
  return Array.isArray(list) ? list.map((definition) => (definition !== null && typeof definition === 'object' ? definition.name : undefined)) : []
}
// 事件口径：会话启动注册由 agent/created（serial，payload
// { agent, source }) 承担——监听器被宿主 await，抛错即会话创建失败。
const agentCreated = async (listeners, agent) => {
  const entry = listeners['agent/created']
  if (entry === undefined || entry.length === 0) throw new Error('agent/created 监听器未注册')
  for (const fn of entry) await fn({ agent, source: 'startup' })
}
// C1 probe 子会话（parent=main-1 已有 R19 与等价补记放行累计的待认领计数、工具集无写）→ 名字集含 save_probe
{
  const c1Probe = claimChild('probe-c1', 'main-1', makeToolsServiceMock([{ name: 'read' }, { name: 'save_probe' }]).service)
  await agentCreated(harness, c1Probe)
  checkTrue('C1 probe 子会话（parent=main-1 有待认领计数）created 后名字集含 save_probe', includedSubsetNamesOf(c1Probe).includes('save_probe'))
}
// C2 executor 子会话（工具集含写、同父 main-1）→ 名字集无 save_probe 且不消费计数
{
  const c2Exec = claimChild('exec-c2', 'main-1', makeToolsServiceMock([{ name: 'read' }, { name: 'write' }]).service)
  await agentCreated(harness, c2Exec)
  checkTrue('C2 executor 子会话（工具集含写）created 后名字集不含 save_probe', !includedSubsetNamesOf(c2Exec).includes('save_probe'))
  // 不消费验证：同父再触发 probe 子会话仍可认领（计数未被 C2 消耗）
  const c2bProbe = claimChild('probe-c2b', 'main-1', makeToolsServiceMock([{ name: 'read' }, { name: 'save_probe' }]).service)
  await agentCreated(harness, c2bProbe)
  checkTrue('C2b 同父再触发 probe 子会话 → 仍可认领（C2 未消费计数）', includedSubsetNamesOf(c2bProbe).includes('save_probe'))
}
// C3 明确角色、同父待认领、无写工具三个条件同时存在；以匿名后继验证名额未被吃掉。
{
  const parent = 'c3-explicit-role-parent'
  const main = { ...mainRouteMain, session: { ...mainRouteMain.session, header: { ...mainRouteMain.session.header, id: parent } } }
  const preStep = (agent) => runWaterfall(harness, 'agent/pre-step', { agent }, async () => ({ kind: 'enter', messages: [] }))
  check('C3 放行委派且新父会话有一条待认领', preExecute(harness, main, 'subagent_probe', {}).kind, 'allow')
  for (const preset of ['extra-plan-reviewer', 'extra-plan-executor', PLANNER_PRESET, 'custom-auditor']) {
    const child = claimChild('c3-' + preset, parent, makeToolsServiceMock([{ name: 'read' }]).service, preset)
    await agentCreated(harness, child)
    check('C3 ' + preset + ' created 名字集不含 save_probe', includedSubsetNamesOf(child).includes('save_probe'), false)
    await preStep(child)
    check('C3 ' + preset + ' pre-step 名字集仍不含 save_probe', includedSubsetNamesOf(child).includes('save_probe'), false)
  }
  const anonymous = claimChild('c3-anonymous', parent, makeToolsServiceMock([{ name: 'read' }]).service)
  await agentCreated(harness, anonymous)
  await preStep(anonymous)
  check('C3 名额留给匿名后继且名字集只出现一次 save_probe', includedSubsetNamesOf(anonymous).filter((name) => name === 'save_probe').length, 1)
  const noQuota = claimChild('c3-no-quota', parent, makeToolsServiceMock([{ name: 'read' }]).service)
  await agentCreated(harness, noQuota)
  check('C3 第二个匿名后继没有名额', includedSubsetNamesOf(noQuota).includes('save_probe'), false)
}
{
  const { createRuntimeLifecycle } = await import('../../lib/runtime-lifecycle.js')
  let schemaReads = 0
  const lifecycle = createRuntimeLifecycle({ isSubagentChild: () => true, toolSchemasOf: () => { schemaReads += 1; return [] }, schemasHasWriteTools: () => false })
  const agent = claimChild('c3-sticky', 'c3-sticky-parent', undefined)
  lifecycle.recordProbeClaim('c3-sticky-parent')
  lifecycle.recordProbeClaim('c3-sticky-parent')
  check('C3 匿名初领及重试只扣一次', [lifecycle.probeClaimFor(agent), lifecycle.probeClaimFor(agent), lifecycle.pendingProbeCount('c3-sticky-parent'), schemaReads], [true, true, 1, 1])
  agent.session.header.agentPreset = 'extra-plan-reviewer'
  check('C3 已认领对象出现非探查者身份也不绕过', lifecycle.probeClaimFor(agent), false)
  Object.defineProperty(agent.session.header, 'agentPreset', { get() { throw new Error('fixture read failure') } })
  check('C3 身份读取失败不抛错也不走 sticky', [lifecycle.probeClaimFor(agent), lifecycle.pendingProbeCount('c3-sticky-parent'), schemaReads], [false, 1, 1])
}

// ── ⑤d 名字集刷新失败路径（0.3.0 收窄后的等价失败面） ──
// 当前注册面：宿主 register 只收 1 参，插件改走 subset.register 一次 + 按 agent set 名字集，认领只剩
// 「名字集多一个 save_probe」；per-agent register 及其注册错误分类不在当前测面（等价覆盖：名字集刷新见 C1-C3 与 W1-W5）。
// 剩下的失败面是 subset.set 抛错：applyToolSubset 必须吞错只 warn，绝不能向 agent/created、pre-step 抛出。
const stepProbe = (listeners, agent) => runWaterfall(listeners, 'agent/pre-step', { agent }, async () => ({ kind: 'enter', messages: [] }))
// C4 subset.set 抛错（0.3.0 唯一剩下的刷新失败面）：吞错只 warn、不向钩子抛出、不改名字集
{
  const { createRuntimeLifecycle } = await import('../../lib/runtime-lifecycle.js')
  const failingSubset = { set() { throw new Error('subset set failed') } }
  const lifecycle = createRuntimeLifecycle({
    isSubagentChild: () => false, isPlannerChild: () => false,
    toolSchemasOf: () => [], schemasHasWriteTools: () => false,
    isRunCodeSubCall: () => false, runCodeDispatchCapText: '',
  })
  const agent = claimChild('c4-failing-subset', 'main-1', makeToolsServiceMock([{ name: 'read' }]).service)
  const warnings = []
  const previousWarn = console.warn
  console.warn = (...items) => { warnings.push(items.map(String).join(' ')) }
  let thrown = null
  try { lifecycle.applyToolSubset(agent, failingSubset) } catch (error) { thrown = error } finally { console.warn = previousWarn }
  checkTrue('C4 subset.set 抛错被 applyToolSubset 吞掉：只 warn「per-agent tool subset refresh failed」且不向钩子抛出', thrown === null && warnings.filter((message) => message.includes('per-agent tool subset refresh failed')).length === 1)
  // 同名重复 set 幂等：第二次 applyToolSubset 仍只改该 agent 的名字集，不产生 per-agent 注册副作用
  const stableSubset = { sets: [], set(scope, names) { this.sets.push([...names]) }, getAll: () => [] }
  lifecycle.applyToolSubset(agent, stableSubset)
  lifecycle.applyToolSubset(agent, stableSubset)
  const mainNames = ['save_plan', 'edit_plan_draft', 'save_probe', 'extra_plan_gate']
  check('C4b 重复 applyToolSubset 幂等：两次下发同名集（无 per-agent 注册累加）', stableSubset.sets, [mainNames, mainNames])
}
// ── ⑥ R-code 系列:F1 桥接（run_code 内嵌套 extra_plan_gate 驱动状态机） ──────
// 嵌套事件 fixture（同 step-00 F-code 系形状）：dispatch-start 的 arguments 为对象形态（含 gate），
// dispatch 的 content 直接是 ContentBlock 数组；当前只保留 tool/ptc-dispatch-start / tool/ptc-dispatch。
const nestedRouteGateArgs = { gate: 'route' }
const nestedPurposeGateArgs = { gate: 'purpose' }
const nestedClarifyGateArgs = { gate: 'clarify', questions: [{ header: '澄清', question: '方案？', options: [{ label: '方案A' }, { label: '方案B' }] }] }

function runDispatchSeriesE(ev) {
  const cdStartE = (name, sid, argsObj) => ({ type: ev.start, data: { rootCallId: 'r1', parentCallId: 'pc1', subCallId: sid, name, arguments: argsObj } })
  const cdEndE = (sid, text, isError = false) => ({ type: ev.end, data: { rootCallId: 'r1', parentCallId: 'pc1', subCallId: sid, name: 'extra_plan_gate', arguments: {}, isError, content: [{ type: 'text', text }] } })

const nestedMainRoute = mainWithEvents([umE(), cdStartE('extra_plan_gate', 'n1', nestedRouteGateArgs), cdEndE('n1', gateJson(routeGateValue('main')))])
const nestedPlanMain = mainWithEvents([umE(), cdStartE('extra_plan_gate', 'n1', nestedRouteGateArgs), cdEndE('n1', gateJson(routeGateValue('plan'))), cdStartE('extra_plan_gate', 'n2', nestedPurposeGateArgs), cdEndE('n2', gateJson(purposeGateValue('refine'))), cdStartE('extra_plan_gate', 'n3', nestedClarifyGateArgs), cdEndE('n3', gateJson(clarifyGateValue()))])
const nestedExecutorMain = mainWithEvents([umE(), cdStartE('extra_plan_gate', 'n1', nestedRouteGateArgs), cdEndE('n1', gateJson(routeGateValue('executor')))])
const nestedRouteNoneMain = mainWithEvents([umE(), cdStartE('extra_plan_gate', 'n1', nestedRouteGateArgs), cdEndE('n1', gateJson(routeGateValue('none')))])
const nestedChannelErrorMain = mainWithEvents([umE(), cdStartE('extra_plan_gate', 'outer1', nestedRouteGateArgs), cdEndE('outer1', gateJson(outcomeGateValue('route', 'channel-error')))])

r = preExecute(harness, nestedMainRoute, 'write', {})
checkTrue('R22 嵌套 route 闸门答 main → write 放行（F1 桥接）', r.kind === 'allow')
r = preExecute(harness, nestedPlanMain, 'subagent_plan', {})
checkTrue('R23 嵌套 route=plan + 嵌套 purpose + 嵌套 clarify → subagent_plan 放行（F1 桥接）', r.kind === 'allow')
r = preExecute(harness, nestedExecutorMain, 'subagent', { run_in_background: true })
checkTrue('R24 嵌套 route 闸门答 executor → subagent 委派放行（F1 桥接）', r.kind === 'allow')
r = preExecute(harness, nestedExecutorMain, 'write', {})
checkTrue('R24a 嵌套 route 闸门答 executor → write deny（执行者路线主会话不直做）且拒句不含 sandbox_permissions 越界指引', r.kind === 'deny' && !String(r.reason).includes('sandbox_permissions'))
r = preExecute(harness, nestedRouteNoneMain, 'write', {})
checkTrue('R24b 嵌套 route 闸门答「不同意」（route=none）→ write deny 且含固定路由确认句', r.kind === 'deny' && String(r.reason).includes(ROUTE_CONFIRM_TEXT))
r = preExecute(harness, nestedPlanMain, 'extra_plan_gate', nestedPurposeGateArgs)
checkTrue('R24c 嵌套 plan 态 extra_plan_gate(gate=purpose) → allow', r.kind === 'allow')
r = preExecute(harness, nestedChannelErrorMain, 'extra_plan_gate', nestedPurposeGateArgs)
checkTrue('R24d 嵌套 channel-error 后 extra_plan_gate → allow（通道故障不推进、不形成死锁）', r.kind === 'allow')

checkTrue('UC27 实际 planner 子调用：上限、隔离、缺根和 next 轨迹', (() => {
  const cap = 2
  const counterHarness = makeHarness({ anchoredBootstrap: false, exploreBudget: cap })
  const planner = (id) => ({ ...childAgent(id, PLANNER_PRESET, () => [DESC]), options: { model: 'deepseek-v4-pro' } })
  const a = planner('uc27-counter-a')
  const b = planner('uc27-counter-b')
  const invoke = (agent, extras) => {
    let nextCalls = 0
    const result = preExecute(counterHarness, agent, 'read', { file_path: 'fixture' }, extras, () => { nextCalls += 1 })
    return { kind: result.kind, reason: result.reason, nextCalls }
  }
  const nested = (rootCallId) => ({ parent: Symbol('uc27'), rootCallId })
  const allows = (result) => result.kind === 'allow' && result.nextCalls === 1
  const denies = (result, expected) => result.kind === 'deny' && result.nextCalls === 0 && result.reason === expected
  return allows(invoke(a, { rootCallId: 'same' }))
    && allows(invoke(a, nested('same'))) && allows(invoke(a, nested('same')))
    && denies(invoke(a, nested('same')), decisions.runCodeDispatchCapText('same', 3, 2))
    && allows(invoke(a, nested('different'))) && allows(invoke(b, nested('same')))
    && denies(invoke(a, nested(undefined)), decisions.runCodeDispatchCapText('?', 1, 2))
})())
}
runDispatchSeriesE({ start: 'tool/ptc-dispatch-start', end: 'tool/ptc-dispatch' })

// ── ⑦ R-code 系列:F4 桥接（ptc 折叠目录只读判定退化为角色信号） ──────────
// ptc 折叠形态（wireSchemas 塌缩为仅 [run_code]）：修复前 executor 被误判只读恒拒 write；
// 修复后目录信号不可用 → 非 probe 默认放行（目录层 deny 兜底）。
const ptcExecutor = childAgent('ptc-executor-1')
await assemble(harness, ptcExecutor, [{ name: 'run_code' }])
r = preExecute(harness, ptcExecutor, 'write', {})
checkTrue('R25 ptc 折叠目录 executor write → 放行（F4 桥接：不再误判只读）', r.kind === 'allow')
// 只读目录（非折叠形态）：原判定路径不受影响，write → deny 且文案含「只读」
const roCatalogChild = childAgent('ro-catalog-1')
await assemble(harness, roCatalogChild, [{ name: 'read' }])
r = preExecute(harness, roCatalogChild, 'write', {})
checkTrue('R26 只读目录 write → deny 且文案含「只读」', r.kind === 'deny' && String(r.reason).includes('只读'))
// 含 write 目录（非折叠形态）：write → 放行
const rwCatalogChild = childAgent('rw-catalog-1')
await assemble(harness, rwCatalogChild, [{ name: 'read' }, { name: 'write' }])
r = preExecute(harness, rwCatalogChild, 'write', {})
checkTrue('R27 含 write 目录 write → 放行', r.kind === 'allow')

// ── ⑧ R-code 系列:F7'（run_code 统一审查关口） ────────────────────────────
// executorBaseEvents：执行者路线 + 澄清（重选路线的基线事件序）
const executorBaseEvents = [umE(), ...routeGateE('executor', 'a1'), ...clarifyGateE('a2')]
const executorReadyMain = mainWithEvents(executorBaseEvents)
const reselectRouteMain = mainWithEvents(executorBaseEvents.concat(routeGateE('main', 'a5')))
const reselectRouteNone = mainWithEvents(executorBaseEvents.concat(routeGateE('none', 'a5')))
const reselectPlanMain = mainWithEvents(executorBaseEvents.concat(routeGateE('plan', 'a5')))
const reselectPlanReadyMain = mainWithEvents(executorBaseEvents.concat(routeGateE('plan', 'a5'), purposeGateE('redo', 'a6'), clarifyGateE('a7')))
const gateChannelErrorEscapeMain = mainWithEvents([umE(), ...channelErrorGateE('route', 'a1')])
const writeCode = { code: "await writeFileSync('x', '1')", description: '写文件' }
const readOnlyCode = { code: "await readFileSync('x', 'utf8')", description: '只读' }
const pwshRedirect = { command: 'Write-Output x > out.txt' }
const pwshRedirectGroup = { code: "await tools.pwsh({ command: 'Write-Output x > out.txt' })", description: 'A09 重定向组成员' }
const pwshDownload = { command: "Invoke-WebRequest -Uri 'https://example.invalid/report.csv' -OutFile:'local report.csv'" }
const pwshDownloadGroup = { code: 'await tools.pwsh(' + JSON.stringify(pwshDownload) + ')', description: '下载落盘组成员' }
const directDownload = preExecute(harness, noneMain, 'pwsh', pwshDownload)
const groupedDownload = preExecute(harness, noneMain, 'run_code', pwshDownloadGroup)
checkTrue('未授权下载落盘：直呼与 run_code 同源拒绝', directDownload.kind === 'deny' && groupedDownload.kind === 'deny' && String(groupedDownload.reason).includes('- pwsh: ' + directDownload.reason))
checkTrue('已授权下载落盘：沿用 main 路线放行', preExecute(harness, mainRouteMain, 'pwsh', pwshDownload).kind === 'allow' && preExecute(harness, mainRouteMain, 'run_code', pwshDownloadGroup).kind === 'allow')

const h3NewItemGroup = { code: "await tools.pwsh({ command: 'New-Item x.txt' })", description: 'H3 直呼聚合同源' }
r = preExecute(harness, noneMain, 'pwsh', { command: 'New-Item x.txt' })
const h3DirectReason = r.kind === 'deny' ? String(r.reason) : ''
let h3GroupNextCalls = 0
const h3Group = preExecute(harness, noneMain, 'run_code', h3NewItemGroup, undefined, () => { h3GroupNextCalls += 1 })
const h3GroupReason = h3Group.kind === 'deny' ? String(h3Group.reason) : ''
checkTrue('H3 直呼/聚合子句同源且整组 next=0', h3DirectReason === H3_REASONS.mainNonePwshNewItem && h3GroupReason.includes('- pwsh: ' + h3DirectReason) && h3GroupNextCalls === 0)
r = preExecute(harness, noneMain, 'pwsh', pwshRedirect)
checkTrue('A09 none 态 pwsh 重定向 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.mainNonePwshRedirect)
r = preExecute(harness, planMain, 'pwsh', pwshRedirect)
checkTrue('A09 plan 态 pwsh 重定向 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.mainPlanPwshRedirect)
r = preExecute(harness, mainRouteMain, 'pwsh', pwshRedirect)
checkTrue('A09 main 态 pwsh 重定向 → allow', r.kind === 'allow')
r = preExecute(harness, executorReadyMain, 'pwsh', { command: 'Write-Output x > out.txt', sandbox_permissions: true })
checkTrue('A09 executor 态 + sandbox_permissions 非字符串 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.mainExecutorPwshRedirect)
r = preExecute(harness, executorReadyMain, 'pwsh', pwshRedirect)
checkTrue('A09 executor 态缺 sandbox_permissions → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.mainExecutorPwshRedirect)
r = preExecute(harness, executorReadyMain, 'pwsh', { command: 'Write-Output x > out.txt', sandbox_permissions: 'workspace-write' })
checkTrue('A09 executor 态字符串权限元数据不能替代路线', r.kind === 'deny' && String(r.reason) === H3_REASONS.mainExecutorPwshRedirect)
r = preExecute(harness, noneMain, 'run_code', pwshRedirectGroup)
checkTrue('A09 none 态 run_code 重定向组成员 → deny + H3 子句同源', r.kind === 'deny' && String(r.reason).includes('- pwsh: ' + H3_REASONS.mainNonePwshRedirect))
r = preExecute(harness, executorReadyMain, 'run_code', pwshRedirectGroup)
checkTrue('A09 executor 态 run_code 重定向组成员缺 sandbox_permissions → deny + H3 子句同源', r.kind === 'deny' && String(r.reason).includes('- pwsh: ' + H3_REASONS.mainExecutorPwshRedirect))
r = preExecute(harness, plannerAgent, 'pwsh', pwshRedirect)
checkTrue('A09 planner pwsh 重定向 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.plannerPwshRedirect)
r = preExecute(harness, probeAgent, 'pwsh', pwshRedirect)
checkTrue('A09 probe 只读 pwsh 重定向 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.probePwshRedirect)
r = preExecute(harness, reviewer, 'run_code', pwshRedirectGroup)
checkTrue('A09 reviewer run_code 重定向组成员 → deny + H3 子句同源', r.kind === 'deny' && String(r.reason).includes('- pwsh: ' + H3_REASONS.reviewerPwshRedirect))


// 重选路线必须复位目的与澄清态；重选 plan 后目的必须重新确认，按 route→purpose→clarify 才恢复放行。
r = preExecute(harness, reselectRouteMain, 'subagent', { run_in_background: true })
checkTrue('R27a 重选 main 路线 → 执行类委派仍 deny（purpose/clarified 复位）', r.kind === 'deny' && String(r.reason).includes('执行类委派未放行：subagent'))
r = preExecute(harness, reselectRouteNone, 'subagent', { run_in_background: true })
checkTrue('R27b 重选「不同意」（route=none）→ 执行类委派仍 deny', r.kind === 'deny' && String(r.reason).includes('执行类委派未放行：subagent'))
r = preExecute(harness, reselectPlanMain, 'subagent', { run_in_background: true })
checkTrue('R27c 重选 plan 路线 → 执行类委派仍 deny', r.kind === 'deny' && String(r.reason).includes('执行类委派未放行：subagent'))
r = preExecute(harness, reselectPlanMain, 'save_probe', {})
checkTrue('R27d 重选 plan 后 save_probe → deny 且含「规划目的尚未确认」', r.kind === 'deny' && String(r.reason).includes('规划目的尚未确认'))
r = preExecute(harness, reselectPlanMain, 'subagent_plan', {})
checkTrue('R27e 重选 plan 后 subagent_plan → deny 且含「规划目的尚未确认」', r.kind === 'deny' && String(r.reason).includes('规划目的尚未确认'))
r = preExecute(harness, reselectPlanReadyMain, 'save_probe', {})
checkTrue('R27f 重选 plan 后按目的→澄清顺序 save_probe → allow', r.kind === 'allow')
r = preExecute(harness, reselectPlanReadyMain, 'subagent_plan', {})
checkTrue('R27g 重选 plan 后按目的→澄清顺序 subagent_plan → allow', r.kind === 'allow')

r = preExecute(harness, noneMain, 'run_code', readOnlyCode)
checkTrue('R28 主会话 none 态 run_code（纯只读）→ 放行（终版：无写模式放行，ptc 死锁解除）', r.kind === 'allow')
r = preExecute(harness, noneMain, 'run_code', writeCode)
checkTrue('R29 主会话 none 态 run_code（含写）→ deny 且聚合含 routeDenyReason(\'write/edit\', { route: \'none\' }) 全文（组判定聚合报错）', r.kind === 'deny' && String(r.reason).includes(routeDenyReason('write/edit', { route: 'none' }, gateRuntime)))
r = preExecute(harness, mainRouteMain, 'run_code', writeCode)
checkTrue('R30 主会话 main 态 run_code（含写）→ 放行（route=main 才可直做）', r.kind === 'allow')
r = preExecute(harness, planMain, 'run_code', readOnlyCode)
checkTrue('R31 主会话 plan 态（目的未定）run_code（纯只读）→ 放行（终版：无写模式放行）', r.kind === 'allow')
r = preExecute(harness, executorReadyMain, 'run_code', readOnlyCode)
checkTrue('R32 主会话 executor 态 run_code（纯只读）→ 放行（v4：组空全过，ptc 死锁解除）', r.kind === 'allow')
r = preExecute(harness, gateChannelErrorEscapeMain, 'run_code', writeCode)
checkTrue('R33 主会话 route 闸门 channel-error（通道故障）后状态不推进 → run_code 含写仍 deny', r.kind === 'deny')
r = preExecute(harness, plannerAgent, 'run_code', readOnlyCode)
checkTrue('R34 planner run_code 纯只读 → 放行', r.kind === 'allow')
// 裸写拒句判据（S4）：期望依据由 lib 的 codeMutationHints 派生——只读角色的 run_code 裸写拒句必须
// 引用本次命中的写模式特征（同族 R35/R36/R40 共用）；kind 判定保留。
const bareWriteDenyOk = (result) => {
  const hints = decisions.codeMutationHints(writeCode.code)
  return hints.length > 0 && result.kind === 'deny' && String(result.reason).includes(hints.join('、'))
}
r = preExecute(harness, plannerAgent, 'run_code', writeCode)
checkTrue('R35 planner run_code 含写 → deny 且拒句引用 codeMutationHints 命中项', bareWriteDenyOk(r))
r = preExecute(harness, reviewer, 'run_code', writeCode)
checkTrue('R36 reviewer（只读目录）run_code 含写 → deny（同判据）', bareWriteDenyOk(r))
r = preExecute(harness, reviewer, 'run_code', readOnlyCode)
checkTrue('R37 reviewer run_code 纯只读 → 放行', r.kind === 'allow')
r = preExecute(harness, executor, 'run_code', writeCode)
checkTrue('R38 executor（含写目录）run_code 含写 → 放行（执行者豁免）', r.kind === 'allow')
r = preExecute(harness, ptcExecutor, 'run_code', writeCode)
checkTrue('R39 ptc 折叠目录 executor run_code 含写 → 放行（折叠默认放行）', r.kind === 'allow')
r = preExecute(harness, probeAgent, 'run_code', writeCode)
checkTrue('R40 probe（只读目录+放行记录）run_code 含写 → deny（同判据）', bareWriteDenyOk(r))
r = preExecute(harness, fresh, 'run_code', writeCode)
checkTrue('R41 缓存未命中子代理 run_code → 放行（fail-open）', r.kind === 'allow')
// ── A10/A11 STATIC-TOOLS：JS literal 参数与角色闸门逐项对拍 ───────────────
const staticToolGroups = [
  ['write', "await tools.write({ file_path: 'x', content: '1', })", noneMain, '路由未确认', false],
  ['edit', "await tools.edit({ file_path: 'x', old_string: 'a', new_string: 'b', })", noneMain, '路由未确认', false],
  // 委派恒立即返回，故 literal 参数用例落在放行侧。
  ['subagent', "await tools.subagent({ task: '执行', })", executorReadyMain, '', true],
  ['subagent_plan', "await tools.subagent_plan({ task: '规划', })", reselectPlanReadyMain, '', true],
  ['save_probe', "await tools.save_probe({ fileMap: [], focusAreas: [], exclusions: [], background: [], })", reselectPlanReadyMain, '', true],
  ['job_kill', "await tools.job_kill({ job_id: 'j1', })", mainRouteMain, '', true],
  // 选项类用例走闸门工具的结构化调用（gate 字段 + 结果经 inspect 呈现）
  ['extra_plan_gate', "const r = await tools.extra_plan_gate({ gate: 'route', }); inspect(r)", noneMain, '', true],
]
for (const [name, code, agent, expectedText, expectedAllow] of staticToolGroups) {
  r = preExecute(harness, agent, 'run_code', { code, description: '静态 literal 工具组 ' + name })
  checkTrue('A10/A11 ' + name + ' JS literal 参数 ' + (expectedAllow ? 'allow' : 'deny'), expectedAllow ? (r.kind === 'allow') : (r.kind === 'deny' && String(r.reason).includes(expectedText)))
}
r = preExecute(harness, executorReadyMain, 'subagent', { task: '执行' })
checkTrue('A11 subagent 真实对象（无后台参数）→ 放行（后台约束在宿主层）', r.kind === 'allow')
r = preExecute(harness, reselectPlanReadyMain, 'subagent_plan', { task: '规划' })
checkTrue('A10 subagent_plan 真实对象（无后台参数）→ 放行（continuable 由宿主管理）', r.kind === 'allow')
r = preExecute(harness, executorReadyMain, 'run_code', { code: "const task = '执行'; await tools.subagent({ task, run_in_background: true })", description: '动态参数运行时兜底' })
checkTrue('A11 动态参数保留 argsText 并交运行时瀑布（不静态猜值）', r.kind === 'allow')


// ── ⑨ R-ptc 系列:F7' 终版修订（ptc 死锁解除 + 嵌套瀑布等价） ───────────────
const nestedAskCode = { code: "const ans = await tools.ask_user_question({ questions: [{ id: 'q1', options: ['直接执行', '进行pro规划', '不同意'] }] })", description: '嵌套ask' }
const nestedPlanCode = { code: "await tools.subagent_plan({ task: '规划', run_in_background: true })", description: '嵌套规划委派' }
const nestedProbeCode = { code: "await tools.subagent_probe({ run_in_background: true })", description: '嵌套探查委派' }

r = preExecute(harness, noneMain, 'run_code', nestedAskCode)
checkTrue('R42 主会话 none 态 run_code（code 含未返回的嵌套 ask_user_question）→ allow', r.kind === 'allow')
r = preExecute(harness, noneMain, 'run_code', nestedPlanCode)
checkTrue('R43 主会话 none 态 run_code（code 含嵌套 subagent_plan）→ deny 且含「子代理未放行：subagent_plan」（v4：组判定按直呼同闸门预审）', r.kind === 'deny' && String(r.reason).includes('子代理未放行：subagent_plan'))
r = preExecute(harness, noneMain, 'subagent_plan', { run_in_background: true })
checkTrue('R44 主会话 none 态直呼 subagent_plan（嵌套瀑布等价）→ deny 且文案含「子代理未放行：subagent_plan」（route 不符，与嵌套调用同文案）', r.kind === 'deny' && String(r.reason).includes('子代理未放行：subagent_plan'))
r = preExecute(harness, noneMain, 'run_code', nestedProbeCode)
checkTrue('R45 主会话 none 态 run_code（code 含嵌套 subagent_probe）→ 放行（外壳不拦嵌套探查委派）', r.kind === 'allow')
r = preExecute(harness, planMain, 'run_code', writeCode)
checkTrue('R46 主会话 plan 态（目的未定）run_code（含写）→ deny 且聚合含 routeDenyReason(\'write/edit\', { route: \'plan\' }) 全文（含「规划态下主会话不可写文件」）', r.kind === 'deny' && String(r.reason).includes(routeDenyReason('write/edit', { route: 'plan' }, gateRuntime)))
r = preExecute(harness, executorReadyMain, 'run_code', writeCode)
checkTrue('R47 主会话 executor 态 run_code（含写）→ deny 且聚合含 routeDenyReason(\'write/edit\', { route: \'executor\' }) 全文（执行者路线主会话不直做）', r.kind === 'deny' && String(r.reason).includes(routeDenyReason('write/edit', { route: 'executor' }, gateRuntime)))
r = preExecute(harness, executorReadyMain, 'run_code', { code: "await tools.subagent({ task: '执行', run_in_background: true })", description: '嵌套委派' })
checkTrue('R48 主会话 executor 态 run_code（code 含嵌套 tools.subagent(run_in_background:true)）→ 放行（v4：组判定 subagent 闸门在 executor 路线放行，ptc 死锁解除）', r.kind === 'allow')
r = preExecute(harness, noneMain, 'run_code', { code: "await writeFileSync('x', '1'); await tools.subagent_plan({ task: '规划', run_in_background: true })", description: '多工具组' })
checkTrue('R49 主会话 none 态 run_code（裸写+subagent_plan 工具组）→ deny 且聚合同时含「路由未确认：write/edit」与「子代理未放行：subagent_plan」（多错误聚合）', r.kind === 'deny' && String(r.reason).includes('路由未确认：write/edit') && String(r.reason).includes('子代理未放行：subagent_plan'))
r = preExecute(harness, noneMain, 'run_code', { code: "try { await tools.read({ file_path: 'x' }) } catch (e) {}\ntry { await tools.read({ file_path: 'x' }) } catch (e) {}\ntry { await tools.subagent_probe({ run_in_background: true }) } catch (e) {}", description: '去重组（独立容错）' })
checkTrue('R50 主会话 none 态 run_code（read 去重×2+subagent_probe(run_in_background:true)）→ 放行（去重后全过）', r.kind === 'allow')
r = preExecute(harness, noneMain, 'run_code', { code: "await tools.write({ file_path: 'x', content: '1' })", description: '显式 write' })
checkTrue('R51 主会话 none 态 run_code（code 含显式 tools.write）→ deny 且聚合含「路由未确认：write/edit」（显式 write 成员与裸写同文案）', r.kind === 'deny' && String(r.reason).includes('路由未确认：write/edit'))

// ── ⑩ R52-R84：全闸门补测（预算与覆盖回归） ─────────────
// 预算耗尽场景：DEFAULT_EXPLORE_BUDGET 组成功配对 = 已用满额（修复A 成功配对口径；预算耗尽后 run_code 组判定仅放行全 FREE_TOOLS 白名单组）。
const budgetEvents = [DESC, ...Array.from({ length: DEFAULT_EXPLORE_BUDGET }, (_, i) => [callE('read', 'b' + i), okE('b' + i, 'ok')]).flat()]
const budgetPlanner = {
  ...childAgent('planner-budget', PLANNER_PRESET, () => budgetEvents),
  options: { model: 'deepseek-v4-pro' },
}
// 预算耗尽拒句由 lib 派生：已用数取 events 实测口径（toolCallsSinceUser），预算取插件 Config 默认（DEFAULT_EXPLORE_BUDGET）。
const budgetUsedCalls = decisions.toolCallsSinceUser(budgetEvents, decisions.FREE_TOOLS)
const budgetExhaustedText = decisions.budgetExhaustedReason(Math.min(budgetUsedCalls, DEFAULT_EXPLORE_BUDGET), DEFAULT_EXPLORE_BUDGET)
const planChildMain = mainWithEvents([umE(), callE('subagent_plan', 'p1', '{}'), okE('p1', '已启动规划子代理 3a7c1e5b-9d2f-4e8a-b6c4-1f0e9d8c7b6a，可 send_message 继续')])
const freeCode = { code: "try { await tools.save_plan({ plan: 'p', checklist: 'c' }) } catch (e) {}", description: 'FREE_TOOLS 组（仅 save_plan）' }
const readMemberCode = { code: "await tools.read({ file_path: 'x' })", description: '读成员' }
const smCode = { code: 'await tools.send_message({ "agent": "session-x", "message": "hi" })', description: 'run_code 组内 send_message 成员' }
const joCode = { code: 'await tools.job_output({ "job_id": "j1", "wait": true })', description: 'job_output 成员' }
const revCode = { code: "await tools.subagent_review({ task: '验收', run_in_background: true })", description: 'subagent_review 成员' }

r = preExecute(harness, noneMain, 'subagent_review', {})
checkTrue('R52 subagent_review 非执行者路线 → deny 且含「执行类委派未放行：subagent_review」', r.kind === 'deny' && String(r.reason).includes('执行类委派未放行：subagent_review'))
r = preExecute(harness, executorReadyMain, 'subagent_review', { run_in_background: true })
checkTrue('R53 subagent_review 执行者路线放行 → allow', r.kind === 'allow')
r = preExecute(harness, executorReadyMain, 'subagent_review', {})
checkTrue('R54 subagent_review 执行者路线无后台参数 → 放行（路线判定仍在，后台闸门已删）', r.kind === 'allow')
r = preExecute(harness, noneMain, 'subagent_fork', {})
checkTrue('R55 subagent_fork 非执行者路线 → deny 且含「执行类委派未放行：subagent_fork」', r.kind === 'deny' && String(r.reason).includes('执行类委派未放行：subagent_fork'))
r = preExecute(harness, executorReadyMain, 'subagent_fork', {})
checkTrue('R58 subagent_fork 执行者路线放行 → allow', r.kind === 'allow')
// 共享安全语义（running deny / idle allow / 未驻留 allow）只经 agent 名称/路径引用表达：
// 目标 ID 一律由 subagents.resolveName 解析（mock 让解析结果等于引用本身），running 判定仍走 agents 服务。
r = await preExecute(harness, noneMain, 'send_message', { agent: 'session-x', message: 'hi' })
checkTrue('R61 send_message 主会话 目标未驻留 → allow（agents 未注入 fail-open，宿主 NOT_RESUMABLE 自理）', r.kind === 'allow')
r = await preExecute(harnessAgents, noneMain, 'send_message', { agent: 'unknown-id', message: 'hi' })
checkTrue('R61b send_message 主会话 目标未驻留（registry 可用、get→undefined）→ allow', r.kind === 'allow')
r = await preExecute(harness, planChildMain, 'send_message', { agent: '3a7c1e5b-9d2f-4e8a-b6c4-1f0e9d8c7b6a', message: 'hi' })
checkTrue('R62 send_message planner 目标 未驻留 → allow（agents 未注入 fail-open 放行）', r.kind === 'allow')
r = await preExecute(harnessAgents, planChildMain, 'send_message', { agent: '3a7c1e5b-9d2f-4e8a-b6c4-1f0e9d8c7b6a', message: 'hi' })
checkTrue('R62b send_message 主会话 目标 running → deny 且含「子代理running中，禁止打扰」', r.kind === 'deny' && String(r.reason).includes('子代理running中，禁止打扰'))
r = await preExecute(harnessAgentsIdle, planChildMain, 'send_message', { agent: '3a7c1e5b-9d2f-4e8a-b6c4-1f0e9d8c7b6a', message: 'hi' })
checkTrue('R62c send_message 主会话 目标 idle → allow（非 running 放行）', r.kind === 'allow')
r = preExecute(harness, mainAgent, 'job_output', { job_id: 'j1', wait: true })
checkTrue('R63 job_output wait → deny 且含「job_output 禁止带 wait: true」', r.kind === 'deny' && String(r.reason).includes('job_output 禁止带 wait: true'))
r = preExecute(harness, mainAgent, 'job_output', { job_id: 'j1' })
checkTrue('R64 job_output 正常 → allow（并 set 计数器，供 R65 查重）', r.kind === 'allow')
r = preExecute(harness, mainAgent, 'job_output', { job_id: 'j1' })
checkTrue('R65 同一后台作业可再次读取', r.kind === 'allow')
r = preExecute(harness, mainAgent, 'job_output', { job_id: 'j2' })
checkTrue('R66 job_output 不同 job → allow', r.kind === 'allow')
r = preExecute(harness, noneMain, 'save_probe', { fileMap: [], focusAreas: [], exclusions: [], background: [] })
checkTrue('R69 save_probe 主会话 none 态 → deny 且含「子代理未放行：save_probe」', r.kind === 'deny' && String(r.reason).includes('子代理未放行：save_probe'))
r = preExecute(harness, planMain, 'save_probe', { fileMap: [], focusAreas: [], exclusions: [], background: [] })
checkTrue('R70 save_probe 主会话 plan 态但目的未定 → deny 且含「规划目的尚未确认」', r.kind === 'deny' && String(r.reason).includes('规划目的尚未确认'))
r = preExecute(harness, planPurposeMain, 'save_probe', { fileMap: [], focusAreas: [], exclusions: [], background: [] })
checkTrue('R70b save_probe 主会话 plan 态（目的已定+已澄清）→ allow', r.kind === 'allow')
r = preExecute(harness, budgetPlanner, 'read', {})
checkTrue('R71 planner 预算耗尽 listener 层 → deny 且拒句与 budgetExhaustedReason 派生值一致', r.kind === 'deny' && String(r.reason).includes(budgetExhaustedText))
r = preExecute(harness, budgetPlanner, 'run_code', freeCode)
checkTrue('R72 planner 预算耗尽 FREE_TOOLS 组 → allow（白名单放行）', r.kind === 'allow')
r = preExecute(harness, budgetPlanner, 'run_code', readMemberCode)
checkTrue('R73 planner 预算耗尽 非豁免组成员（read）→ deny 且含 budgetExhaustedReason 派生拒句与「仅可调用 save_plan/edit_plan_draft」', r.kind === 'deny' && String(r.reason).includes(budgetExhaustedText) && String(r.reason).includes('仅可调用 save_plan/edit_plan_draft'))
const emptyGroupCode = { code: 'const x = 1', description: '空组（无 tools 调用）' }
const dynamicMemberCode = { code: "const fn = 'read'\nawait tools[fn]({ file_path: 'x' })", description: '动态访问成员' }
const spOnlyCode = { code: 'await tools.save_plan({ "plan": "p", "checklist": "c" })', description: '仅 save_plan 成员' }
r = preExecute(harness, budgetPlanner, 'run_code', emptyGroupCode)
checkTrue('R74 planner 预算耗尽 空组（无 tools 调用）→ deny 且含 budgetExhaustedReason 派生拒句与「仅可调用 save_plan/edit_plan_draft」', r.kind === 'deny' && String(r.reason).includes(budgetExhaustedText) && String(r.reason).includes('仅可调用 save_plan/edit_plan_draft'))
r = preExecute(harness, budgetPlanner, 'run_code', dynamicMemberCode)
checkTrue('R74b planner 预算耗尽 动态访问成员（tools[var]）→ deny 且含 budgetExhaustedReason 派生拒句与「仅可调用 save_plan/edit_plan_draft」', r.kind === 'deny' && String(r.reason).includes(budgetExhaustedText) && String(r.reason).includes('仅可调用 save_plan/edit_plan_draft'))
r = preExecute(harness, budgetPlanner, 'run_code', spOnlyCode)
checkTrue('R75 planner 预算耗尽 仅 save_plan 单成员 → allow', r.kind === 'allow')
const freePlusNested = { code: freeCode.code + '\nawait tools.run_code({ code: ' + JSON.stringify(freeCode.code) + ' })', description: '免计与保留名混组只作判定' }
const freePlusNestedDecision = decisions.runCodeGroupDenyReason(undefined, { arguments: freePlusNested }, { kind: 'planner' }, { events: budgetEvents, exploreBudget: DEFAULT_EXPLORE_BUDGET, gateRuntime })
checkTrue('R75b 满额混入内层保留名不是全免计，保留根白名单拒因', typeof freePlusNestedDecision === 'string' && freePlusNestedDecision.includes('run_code 不支持脚本套脚本') && freePlusNestedDecision.includes('仅可调用 save_plan/edit_plan_draft'))
r = preExecute(harness, plannerAgent, 'pwsh', { command: 'New-Item x.txt' })
checkTrue('R76 planner pwsh 写 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.plannerPwshNewItem)
r = preExecute(harness, plannerAgent, 'bash', { command: 'rm -rf x' })
checkTrue('R77 planner bash 写 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.plannerBashRm)
r = preExecute(harness, probeAgent, 'bash', { command: 'rm -rf x' })
checkTrue('R78 probe bash 写 → deny + H3 完整依据', r.kind === 'deny' && String(r.reason) === H3_REASONS.probeBashRm)
const unknownControlChild = { session: { header: { id: 'unknown-control-child', origin: 'subagent', delegationDepth: 1, parentSession: 'missing-live-parent', agentPreset: 'extra-plan-unknown' }, snapshotEvents: () => [] }, options: {}, ctx: undefined }
const controlChildCases = [
  ['planner', plannerAgent, harness],
  ['prober', probeAgent, harness],
  ['reviewer', reviewer, harness],
  ['executor', executor, harness],
  // registry 可用但 parentSession 缺失：live=false；原始 isSubagentChild 仍必须拒绝控制工具。
  ['unknown-child', unknownControlChild, harnessAgents],
]
for (const [roleName, agent, caseHarness] of controlChildCases) {
  const args = { agent: 'parent', message: 'hi' }
  const unknownWarnings = []
  const captureUnknownWarning = roleName === 'unknown-child'
  const previousWarn = console.warn
  if (captureUnknownWarning) console.warn = (...items) => { unknownWarnings.push(items.map(String).join(' ')); previousWarn(...items) }
  try { r = preExecute(caseHarness, agent, 'send_message', args) } finally { if (captureUnknownWarning) console.warn = previousWarn }
  checkTrue('R79 ' + roleName + ' send_message 直呼 → deny（childControlGateReason）', r.kind === 'deny' && String(r.reason).includes('子代理禁止调用 send_message'))
  if (captureUnknownWarning) checkTrue('R79 unknown-child live parent 缺失 → 恰一次 live without its parent 警告且仍按原始 child deny', unknownWarnings.filter((message) => message.includes('live without its parent')).length === 1 && r.kind === 'deny')
  let nextCalls = 0
  r = preExecute(caseHarness, agent, 'run_code', { code: 'await tools.send_message({})' }, undefined, () => { nextCalls += 1 })
  checkTrue('R83 ' + roleName + ' 普通根控制组拒绝且 next=0', r.kind === 'deny' && String(r.reason).includes('子代理禁止调用 send_message') && nextCalls === 0)
  r = preExecute(caseHarness, agent, 'send_message', args, { parent: Symbol('r83-member'), rootCallId: 'r83' }, () => { nextCalls += 1 })
  checkTrue('R83b ' + roleName + ' 合成普通实际成员仍过控制闸', r.kind === 'deny' && String(r.reason).includes('子代理禁止调用 send_message') && nextCalls === 0)
  const nestedControlCode = { code: 'await tools.run_code({ "code": ' + JSON.stringify('await tools.send_message({})') + ' })', description: '一层嵌套控制工具组' }
  r = preExecute(caseHarness, agent, 'run_code', nestedControlCode, undefined, () => { nextCalls += 1 })
  checkTrue('R83c ' + roleName + ' 内层不支持，且无内层控制误报', r.kind === 'deny' && String(r.reason).includes('run_code 不支持脚本套脚本') && !String(r.reason).includes('子代理禁止调用 send_message') && nextCalls === 0)
}
// 共享安全语义：目标只经 agent 名称/路径引用表达（解析走 subagents.resolveName），running 仍拒、idle/未驻留放行。
for (const target of ['running', 'idle', 'unresident']) {
  const args = { agent: target === 'running' ? 'session-x' : target === 'idle' ? 'session-idle' : 'unknown-id', message: 'hi' }
  r = await preExecute(target === 'running' ? harnessAgents : target === 'idle' ? harnessAgentsIdle : harness, mainAgent, 'send_message', args)
  checkTrue('R84 main send_message ' + target + ' → allow/running 拒绝合同', target === 'running' ? r.kind === 'deny' && String(r.reason).includes('子代理running中，禁止打扰') : r.kind === 'allow')
}
// 执行者目标路线闸门（G1-2/G1-3）：目标预设为 extra-plan-executor 时只在 route=executor 放行，
// 其余路线一律拒（含 idle 续轮），running 拒绝独立保留在上；目标预设经 gateCtx.targetPresetOf 提供。
const executorTargetAgents = { get: () => ({ status: 'idle', session: { header: { agentPreset: 'extra-plan-executor' } } }) }
const reviewerTargetAgents = { get: () => ({ status: 'idle', session: { header: { agentPreset: 'extra-plan-reviewer' } } }) }
const harnessExecutorTarget = makeHarness({ anchoredBootstrap: false, subagents: resolveNameAsRef, agents: executorTargetAgents })
const harnessReviewerTarget = makeHarness({ anchoredBootstrap: false, subagents: resolveNameAsRef, agents: reviewerTargetAgents })
const executorTargetArgs = { agent: 'session-x', message: 'hi' }
const EXECUTOR_TARGET_DENY_TEXT = '执行者目标仅在执行者执行路线下可发送'
for (const [routeLabel, routeCaller] of [['none', noneMain], ['main', mainRouteMain], ['plan', planMain]]) {
  r = await preExecute(harnessExecutorTarget, routeCaller, 'send_message', executorTargetArgs)
  checkTrue('R85 执行者目标 route=' + routeLabel + ' → deny 且含「执行者目标仅在执行者执行路线下可发送」', r.kind === 'deny' && String(r.reason).includes(EXECUTOR_TARGET_DENY_TEXT))
}
r = await preExecute(harnessExecutorTarget, executorRouteMain, 'send_message', executorTargetArgs)
checkTrue('R85b 执行者目标 route=executor → allow（唯一放行路线）', r.kind === 'allow')
r = await preExecute(harnessReviewerTarget, noneMain, 'send_message', executorTargetArgs)
checkTrue('R85c reviewer 目标 route=none → allow（闸门只认执行者预设）', r.kind === 'allow')
const coldTargetObserves = []
const coldTargetDisposes = []
const harnessColdExecutorTarget = makeHarness({
  anchoredBootstrap: false,
  subagents: resolveNameAsRef,
  sessionQuery: {
    observeSession: (id, options) => {
      coldTargetObserves.push({ id, options })
      return { header: { agentPreset: 'extra-plan-executor' }, [Symbol.dispose]() { coldTargetDisposes.push(id) } }
    },
  },
})
r = await preExecute(harnessColdExecutorTarget, noneMain, 'send_message', executorTargetArgs)
checkTrue('R85d 冷目标（未驻留）经 observeSession(projectionMode=none) 预取执行者预设 route=none → deny 且租约已释放', r.kind === 'deny' && String(r.reason).includes(EXECUTOR_TARGET_DENY_TEXT) && coldTargetObserves.length === 1 && coldTargetObserves[0].id === 'session-x' && coldTargetObserves[0].options?.projectionMode === 'none' && coldTargetDisposes.length === 1)
r = await preExecute(harnessExecutorTarget, noneMain, 'run_code', smCode)
checkTrue('R85e 组内 send_message 静态成员目标为执行者 route=none → deny 且聚合含执行者目标闸门文案（组判定同源）', r.kind === 'deny' && String(r.reason).includes(EXECUTOR_TARGET_DENY_TEXT))
r = preExecute(harness, planMain, 'subagent_plan', { run_in_background: false })
checkTrue('R81 subagent_plan 目的未定+前台参数 → deny 且含「规划目的尚未确认」', r.kind === 'deny' && String(r.reason).includes('规划目的尚未确认'))
r = preExecute(harness, planPurposeMain, 'subagent_plan', { task: '规划' })
checkTrue('R81b subagent_plan 目的已定+无后台参数 → 放行', r.kind === 'allow')
r = preExecute(harness, planPurposeMain, 'subagent_plan', {})
checkTrue('R81c subagent_plan 目的已定+不传参 → allow', r.kind === 'allow')
r = preExecute(harness, noneMain, 'cordis_inspect', {})
checkTrue('R82 cordis 只读族 → allow', r.kind === 'allow')
r = await preExecute(harness, noneMain, 'run_code', smCode)
checkTrue('R83 组内 send_message 成员 → allow（组判定放行）', r.kind === 'allow')
r = await preExecute(harnessAgents, noneMain, 'run_code', smCode)
checkTrue('R83b harnessAgents 组内 send_message 成员目标 running → deny 且聚合含「子代理running中，禁止打扰」（组判定同口径，gateCtx 透传 getAgents）', r.kind === 'deny' && String(r.reason).includes('子代理running中，禁止打扰'))
r = preExecute(harness, executorReadyMain, 'run_code', revCode)
checkTrue('R84 组内 subagent_review 成员（执行者路线）→ allow', r.kind === 'allow')
r = preExecute(harness, noneMain, 'run_code', joCode)
checkTrue('R85 组内 job_output wait 成员 → deny 且含「job_output 禁止带 wait: true」', r.kind === 'deny' && String(r.reason).includes('job_output 禁止带 wait: true'))
r = preExecute(harness, noneMain, 'run_code', revCode)
checkTrue('R86 组内 subagent_review 成员非执行者路线 → deny 且含「执行类委派未放行：subagent_review」', r.kind === 'deny' && String(r.reason).includes('执行类委派未放行：subagent_review'))

// 新 agent 名称/路径参数与 subagents.resolveName 的异常、取消和本轮去重回归。
// 旧 ID 参数、child 硬拒及共享安全断言不归本兼容块。
{
  const rc2Caller = mainWithEvents([])
  const rc2Signal = new AbortController().signal
  const rc2ResolveCalls = []
  const rc2TargetIds = new Map([
    ['lead', 'rc2-target-id'],
    ['plugins/lead', 'rc2-target-id'],
    ['rc2-target-id', 'rc2-target-id'],
    ['priority-name', 'rc2-target-id'],
    ['cold-name', 'rc2-cold-target'],
  ])
  const rc2AgentGets = []
  const rc2Harness = makeHarness({
    agents: { get: (id) => { rc2AgentGets.push(id); return id === 'rc2-target-id' ? { status: 'idle' } : id === 'session-x' ? { status: 'running' } : undefined } },
    subagents: {
      resolveName: async (caller, ref, signal) => {
        const targetId = rc2TargetIds.get(ref)
        rc2ResolveCalls.push({ caller, ref, signal, targetId })
        return targetId
      },
    },
  })
  let rc2NextCalls = 0
  const rc2Lead = await preExecute(rc2Harness, rc2Caller, 'send_message', { agent: 'lead', message: 'hi' }, { signal: rc2Signal }, () => { rc2NextCalls += 1 })
  const rc2Path = await preExecute(rc2Harness, rc2Caller, 'send_message', { agent: 'plugins/lead', message: 'hi' }, { signal: rc2Signal }, () => { rc2NextCalls += 1 })
  const rc2SessionId = await preExecute(rc2Harness, rc2Caller, 'send_message', { agent: 'rc2-target-id', message: 'hi' }, { signal: rc2Signal }, () => { rc2NextCalls += 1 })
  checkTrue('新 agent 名称/路径/Session ID 分别解析并放行', rc2Lead?.kind === 'allow' && rc2Path?.kind === 'allow' && rc2SessionId?.kind === 'allow')
  const rc2ColdBefore = rc2ResolveCalls.length
  let rc2ColdNext = 0
  const rc2Cold = await preExecute(rc2Harness, rc2Caller, 'send_message', { agent: 'cold-name', message: 'cold' }, { signal: rc2Signal }, () => { rc2ColdNext += 1 })
  const rc2ColdCall = rc2ResolveCalls.at(-1)
  checkTrue('新参数冷目标独立用例：解析到明确冷ID、registry缺席仍allow且next一次', rc2Cold?.kind === 'allow' && rc2ResolveCalls.length === rc2ColdBefore + 1 && rc2ColdCall?.caller === rc2Caller && rc2ColdCall?.ref === 'cold-name' && rc2ColdCall?.signal === rc2Signal && rc2ColdCall?.targetId === 'rc2-cold-target' && rc2AgentGets.at(-1) === 'rc2-cold-target' && rc2ColdNext === 1)
  checkTrue('resolveName 精确收到 caller/ref/signal', rc2ResolveCalls[0]?.caller === rc2Caller && rc2ResolveCalls[0]?.ref === 'lead' && rc2ResolveCalls[0]?.signal === rc2Signal && rc2NextCalls === 3)
  const rc2DedupeBefore = rc2ResolveCalls.length
  const rc2Dedupe = await preExecute(rc2Harness, rc2Caller, 'send_message', { agent: 'lead', message: 'same ref' }, { signal: rc2Signal }, () => { rc2NextCalls += 1 })
  checkTrue('同一 ref 在一次监听调用内去重且最终只next一次', rc2Dedupe?.kind === 'allow' && rc2ResolveCalls.length === rc2DedupeBefore + 1 && rc2NextCalls === 4)
  let rc2Status = 'idle'
  let rc2StatusResolveCalls = 0
  let rc2StatusNext = 0
  const rc2StatusHarness = makeHarness({
    agents: { get: (id) => id === 'rc2-status-target' ? { status: rc2Status } : undefined },
    subagents: { resolveName: async () => { rc2StatusResolveCalls += 1; return 'rc2-status-target' } },
  })
  const rc2StatusFirst = await preExecute(rc2StatusHarness, rc2Caller, 'send_message', { agent: 'lead', message: 'first' }, { signal: rc2Signal }, () => { rc2StatusNext += 1 })
  rc2Status = 'running'
  const rc2StatusSecond = await preExecute(rc2StatusHarness, rc2Caller, 'send_message', { agent: 'lead', message: 'second' }, { signal: rc2Signal }, () => { rc2StatusNext += 1 })
  checkTrue('两次状态变更不缓存：idle放行后running重新解析并拒绝', rc2StatusFirst?.kind === 'allow' && rc2StatusSecond?.kind === 'deny' && String(rc2StatusSecond.reason).includes('子代理running中，禁止打扰') && rc2StatusResolveCalls === 2 && rc2StatusNext === 1)

  let rc2MissingError
  let rc2MissingNext = 0
  try {
    await preExecute(makeHarness({ agents: { get: () => ({ status: 'idle' }) } }), rc2Caller, 'send_message', { agent: 'lead', message: 'missing' }, { signal: rc2Signal }, () => { rc2MissingNext += 1 })
  } catch (error) { rc2MissingError = error }
  checkTrue('缺 resolveName 明确抛错且next=0', rc2MissingError instanceof Error && String(rc2MissingError.message).includes('subagents.resolveName(agent, ref, exec.signal)') && rc2MissingNext === 0)

  const rc2ResolveFailure = { marker: 'rc2 resolve failure' }
  let rc2FailureObserved
  let rc2FailureNext = 0
  try {
    await preExecute(makeHarness({ agents: { get: () => ({ status: 'idle' }) }, subagents: { resolveName: async () => { throw rc2ResolveFailure } } }), rc2Caller, 'send_message', { agent: 'lead', message: 'failure' }, { signal: rc2Signal }, () => { rc2FailureNext += 1 })
  } catch (error) { rc2FailureObserved = error }
  checkTrue('解析异常原对象传播且next=0', rc2FailureObserved === rc2ResolveFailure && rc2FailureNext === 0)

  const rc2CancelController = new AbortController()
  const rc2CancelError = new Error('rc2 cancelled')
  rc2CancelController.abort(rc2CancelError)
  let rc2CancelObserved
  let rc2CancelSignal
  let rc2CancelNext = 0
  try {
    await preExecute(makeHarness({ agents: { get: () => ({ status: 'idle' }) }, subagents: { resolveName: async (caller, ref, signal) => { rc2CancelSignal = signal; throw signal.reason } } }), rc2Caller, 'send_message', { agent: 'lead', message: 'cancel' }, { signal: rc2CancelController.signal }, () => { rc2CancelNext += 1 })
  } catch (error) { rc2CancelObserved = error }
  checkTrue('signal取消原对象传播、signal原样透传且next=0', rc2CancelObserved === rc2CancelError && rc2CancelSignal === rc2CancelController.signal && rc2CancelNext === 0)

  let rc2ChildResolveCalls = 0
  const rc2ChildHarness = makeHarness({ subagents: { resolveName: async () => { rc2ChildResolveCalls += 1; return 'rc2-child-target' } } })
  let rc2ChildNext = 0
  const rc2ChildDirect = preExecute(rc2ChildHarness, childAgent('rc2-child'), 'send_message', { agent: 'lead', message: 'child' }, undefined, () => { rc2ChildNext += 1 })
  checkTrue('其它已有拒因（child直呼）先拒绝且不解析', rc2ChildDirect.kind === 'deny' && rc2ChildResolveCalls === 0 && rc2ChildNext === 0)

  // 新 agent 异步解析混合组独立受测；同一 ref 两次 send 用不同 message，解析只应一次。
  const rc2NewMixedAgent = mainWithEvents([])
  const rc2NewMixedEventsBefore = rc2NewMixedAgent.session.snapshotEvents().length
  const rc2NewMixedResolveCalls = []
  const rc2NewMixedHarness = makeHarness({
    agents: { get: (id) => id === 'rc2-new-running' ? { status: 'running' } : undefined },
    subagents: { resolveName: async (caller, ref, signal) => { rc2NewMixedResolveCalls.push({ caller, ref, signal, targetId: 'rc2-new-running' }); return 'rc2-new-running' } },
  })
  const rc2NewMixedCode = { code: [
    "await tools.send_message({ agent: 'lead', message: 'running-new-1' })",
    "await tools.send_message({ agent: 'lead', message: 'running-new-2' })",
    "await tools.job_output({ job_id: 'rc2-new-mixed-job' })",
    "await tools.job_list({})",
    "await tools.list_agents({})",
  ].join(String.fromCharCode(10)), description: '静态新agent混合组 running send_message' }
  let rc2NewMixedSyntaxError = null
  try { new Function('return (async () => {' + rc2NewMixedCode.code + String.fromCharCode(10) + '})') } catch (error) { rc2NewMixedSyntaxError = error }
  checkTrue('静态新agent混合组代码仅编译且含真实换行', rc2NewMixedSyntaxError === null && rc2NewMixedCode.code.includes(String.fromCharCode(10)) && !rc2NewMixedCode.code.includes(String.fromCharCode(92) + 'n'))
  let rc2NewMixedNext = 0
  const rc2NewMixed = await preExecute(rc2NewMixedHarness, rc2NewMixedAgent, 'run_code', rc2NewMixedCode, { signal: rc2Signal }, () => { rc2NewMixedNext += 1 })
  const rc2NewMixedEventsAfter = rc2NewMixedAgent.session.snapshotEvents().length
  const rc2NewMixedJob = preExecute(rc2NewMixedHarness, rc2NewMixedAgent, 'job_output', { job_id: 'rc2-new-mixed-job' })
  const rc2NewMixedJobs = preExecute(rc2NewMixedHarness, rc2NewMixedAgent, 'job_list', {})
  const rc2NewMixedAgents = preExecute(rc2NewMixedHarness, rc2NewMixedAgent, 'list_agents', {})
  const rc2NewMixedResolve = rc2NewMixedResolveCalls[0]
  checkTrue('静态新agent混合组解析一次后running拒、next=0、事件不变且job/poll首调无污染', rc2NewMixed?.kind === 'deny' && String(rc2NewMixed.reason).includes('子代理running中，禁止打扰') && rc2NewMixedNext === 0 && rc2NewMixedEventsBefore === rc2NewMixedEventsAfter && rc2NewMixedResolveCalls.length === 1 && rc2NewMixedResolve?.caller === rc2NewMixedAgent && rc2NewMixedResolve?.ref === 'lead' && rc2NewMixedResolve?.signal === rc2Signal && rc2NewMixedResolve?.targetId === 'rc2-new-running' && rc2NewMixedJob.kind === 'allow' && rc2NewMixedJobs.kind === 'allow' && rc2NewMixedAgents.kind === 'allow')

  const rc2DynamicCalls = []
  const rc2DynamicHarness = makeHarness({
    agents: { get: (id) => id === 'rc2-dynamic-running' ? { status: 'running' } : undefined },
    subagents: { resolveName: async (caller, ref, signal) => { rc2DynamicCalls.push({ caller, ref, signal }); return 'rc2-dynamic-running' } },
  })
  const rc2DynamicAgent = mainWithEvents([])
  let rc2DynamicOuterNext = 0
  let rc2DynamicInnerNext = 0
  const rc2DynamicOuter = preExecute(rc2DynamicHarness, rc2DynamicAgent, 'run_code', { code: "const ref = 'lead'; await tools.send_message({ agent: ref, message: 'dynamic' })", description: '动态参数外层静态组' }, undefined, () => { rc2DynamicOuterNext += 1 })
  const rc2DynamicInner = await preExecute(rc2DynamicHarness, rc2DynamicAgent, 'send_message', { agent: 'lead', message: 'dynamic' }, { rootCallId: 'rc2-dynamic', parent: Symbol('rc2-dynamic') }, () => { rc2DynamicInnerNext += 1 })
  checkTrue('动态参数实际pre-execute重入 → 外层放行、内层按running拒绝且next=0', rc2DynamicOuter.kind === 'allow' && rc2DynamicOuterNext === 1 && rc2DynamicInner?.kind === 'deny' && String(rc2DynamicInner.reason).includes('子代理running中，禁止打扰') && rc2DynamicInnerNext === 0 && rc2DynamicCalls.length === 1)

  const rc2ChildCases = [
    ['planner', plannerAgent],
    ['prober', probeAgent],
    ['reviewer', reviewer],
    ['executor', executor],
    ['unknown-child', unknownControlChild],
  ]
  for (const [roleName, child] of rc2ChildCases) {
    let resolveCalls = 0
    const childHarness = makeHarness({ subagents: { resolveName: async () => { resolveCalls += 1; return 'rc2-child-target' } } })
    for (const [shape, args] of [['agent 引用', { agent: 'lead', message: 'hi' }]]) {
      let nextCalls = 0
      const result = preExecute(childHarness, child, 'send_message', args, undefined, () => { nextCalls += 1 })
      checkTrue(shape + ' ' + roleName + ' 直呼 send_message 硬拒、解析spy=0', result.kind === 'deny' && nextCalls === 0 && resolveCalls === 0)
      const code = 'await tools.send_message(' + JSON.stringify(args) + ')'
      nextCalls = 0
      const groupResult = preExecute(childHarness, child, 'run_code', { code, description: shape + ' PTC send_message' }, undefined, () => { nextCalls += 1 })
      checkTrue(shape + ' ' + roleName + ' PTC send_message 硬拒、解析spy=0、next=0', groupResult.kind === 'deny' && nextCalls === 0 && resolveCalls === 0)
    }
  }
}

// ── ⑭b T3：主会话 save_plan 受限规划工件（任意路由态放行，D8-B 口径） ──────
// 内容闸门与规划子代理共用同一 defineSavePlan 实现（强度一致），本节只锁路由闸门；
// save_plan 不受路由态限制：mainGateReason 无显式分支，由兜底 return null 放行 —— 逐态锁定。
// 反面证据：write/edit → R29、写 shell/subagent_plan/执行委派各节照旧。
const planUnclarifiedMain = mainWithEvents([umE(), ...routeGateE('plan', 'a1')])
r = preExecute(harness, mainRouteMain, 'save_plan', { plan: 'p', checklist: 'c' })
checkTrue('T3-1 主会话 main 态 save_plan → allow（受限工件）', r.kind === 'allow')
r = preExecute(harness, noneMain, 'save_plan', { plan: 'p', checklist: 'c' })
checkTrue('T3-2 主会话 none 态 save_plan → allow（路由态不再拦截）', r.kind === 'allow')
r = preExecute(harness, planUnclarifiedMain, 'save_plan', { plan: 'p', checklist: 'c' })
checkTrue('T3-3 主会话 plan 未澄清态 save_plan → allow（路由态不再拦截）', r.kind === 'allow')
r = preExecute(harness, planMain, 'save_plan', { plan: 'p', checklist: 'c' })
checkTrue('T3-4 主会话 plan 态(目的未定·未澄清) save_plan → allow（路由态不再拦截）', r.kind === 'allow')
r = preExecute(harness, executorReadyMain, 'save_plan', { plan: 'p', checklist: 'c' })
// 注：executor 路线（执行者委派）同样放行 save_plan——本工件只受内容闸门约束，不受路线限制。
checkTrue('T3-5 主会话 executor 态 save_plan → allow', r.kind === 'allow')

// ── ⑭c T5：planner 不得委派探查者（subagent_probe 仅主会话可用） ───────────
// planner 身份由 header.agentPreset 精确判定，descriptor.mode 不再承担角色判据；
// 三态各锁一次，确认在隔离夹具中拒绝不依赖 route（闸门只看 isPlanner）。
const plannerWithEvents = (events) => ({
  ...childAgent('planner-1', PLANNER_PRESET, () => [DESC, ...events]),
  options: { model: 'deepseek-v4-pro' },
})
const plannerProbeStates = [
  ['T5-1 planner none 态', plannerWithEvents([])],
  ['T5-2 planner plan 态（目的未定）', plannerWithEvents([umE(), ...routeGateE('plan', 'a1'), ...clarifyGateE('a2')])],
  ['T5-3 planner main 态', plannerWithEvents([umE(), ...routeGateE('main', 'a1')])],
]
for (const [label, agent] of plannerProbeStates) {
  r = preExecute(harness, agent, 'subagent_probe', { run_in_background: true })
  checkTrue(label + ' 直呼 subagent_probe(run_in_background: true) → deny 且含「仅主会话可用」与「申请继续探查」', r.kind === 'deny' && String(r.reason).includes('仅主会话可用') && String(r.reason).includes('申请继续探查'))
}
r = preExecute(harness, plannerAgent, 'subagent_probe', {})
checkTrue('T5-4 planner 缺 run_in_background → 角色拒绝分支先命中（含「规划子代理不得委派探查者」）', r.kind === 'deny' && String(r.reason).includes('规划子代理不得委派探查者'))
const nestedProbeGroupCode = { code: "await tools.subagent_probe({ run_in_background: true })", description: '嵌套探查委派' }
r = preExecute(harness, plannerAgent, 'run_code', nestedProbeGroupCode)
checkTrue('T5-5 planner 经 run_code 组内调用 subagent_probe 成员 → 聚合拒绝（含「仅主会话可用」与「申请继续探查」）', r.kind === 'deny' && String(r.reason).includes('run_code 拆解预审未通过') && String(r.reason).includes('仅主会话可用') && String(r.reason).includes('申请继续探查'))
r = preExecute(harness, noneMain, 'run_code', nestedProbeGroupCode)
checkTrue('T5-6 主会话 none 态 run_code 组内 subagent_probe → 仍放行（禁令只针对 planner）', r.kind === 'allow')
const childProbeGate = childAgent('child-probe-gate', 'extra-plan-prober')
await assemble(harness, childProbeGate, [{ name: 'read' }, { name: 'glob' }, { name: 'save_probe' }])
r = preExecute(harness, childProbeGate, 'subagent_probe', { run_in_background: true })
checkTrue('T5-7 非 planner child 直呼 subagent_probe → 第二道防线拒绝且保持只读角色文案', r.kind === 'deny' && String(r.reason).includes('只读子代理不得委派探查者'))
r = preExecute(harness, unknownControlChild, 'subagent_probe', {})
checkTrue('T5 持久子会话身份不能获主会话委派资格', r.kind === 'deny')
r = preExecute(harness, childProbeGate, 'run_code', nestedProbeGroupCode)
checkTrue('T5-8 非 planner child 经 run_code 调用 subagent_probe → 聚合拒绝', r.kind === 'deny' && String(r.reason).includes('只读子代理不得委派探查者'))
const customPlanHarness = makeHarness({ planTool: 'custom_plan' })
r = preExecute(customPlanHarness, noneMain, 'custom_plan', {})
checkTrue('T5-9 自定义 planTool 拒绝文案使用真实工具名而非 subagent_plan', r.kind === 'deny' && String(r.reason).includes('custom_plan') && !String(r.reason).includes('子代理未放行：subagent_plan'))

// ── ⑨ PTC/HN/HB 锚定基线（首轮按真实 phase、mode、role 分支） ─────────────
// 宿主 read tool 的注册 schema 复刻（registry mock）：F/PTC 不再渲染它，仅供工具过滤/mode 判定。
const PTC_READ_SCHEMA = {
  name: 'read',
  description: 'Read a UTF-8 text file and return line-numbered content.',
  parameters: { type: 'object', required: ['file_path'], properties: { file_path: { type: 'string', description: 'Path to read, resolved by the filesystem backend.' }, offset: { type: 'number', description: '1-based first line to return. Defaults to 1.' }, limit: { type: 'number', description: 'Maximum number of lines to return. Defaults to 2000.' } }, additionalProperties: false },
  output: { type: 'object', additionalProperties: true },
}
const PTC_BOOT_SCHEMAS = [PTC_READ_SCHEMA, { name: 'run_code', description: 'Run a program.', parameters: { type: 'object' }, output: { type: 'object', additionalProperties: true } }]
const ptcBootAgent = {
  session: { header: { id: 'ptc-boot-main', cwd: 'C:/work' }, snapshotEvents: () => [] },
  options: {},
  ctx: { get: (name) => name === 'tools' ? makeToolsServiceMock(PTC_BOOT_SCHEMAS).service : undefined },
}
const ptcBootSections = [
  // 宿主仍会下发 tools:ptc-only；插件 HP 分支已按用户要求停用该段透传（下方断言其不出现在产物中）。
  { name: 'tools:ptc-only', text: 'Only the run_code transport is directly callable.' },
  // 宿主 tool:read 直通段（N/P/B 与 L 段的夹具值）：F/PTC 由插件借槽覆盖为变量②手写文案，
  // 故此处放哨兵串，断言要求 F 段产物可以被区分出来（hintReadOk 且不等于本夹具）。
  { name: 'tool:read', text: HOST_READ_FIXTURE },
  { name: 'tools:sdk', text: 'Original SDK declarations should be replaced in HP.' },
  { name: 'matrix-user-section', text: 'ordinary section' },
]
const hpMain = await assemble(harnessBoot, ptcBootAgent, [{ name: 'run_code' }], ptcBootSections)
const hpRead = Array.isArray(hpMain.sections) ? hpMain.sections.find((section) => section.name === 'tool:read') : undefined
const hpReadText = hpRead !== undefined && typeof hpRead.text === 'string' ? hpRead.text : ''
check('P1 HP0 主会话首轮 tools 恰为 [run_code]', hpMain.tools.map((tool) => tool.name), ['run_code'])
check('P2 HP0 sections 恰为 persona/read 两项（宿主 tools:ptc-only 段已停用）', hpMain.sections.map((section) => section.name), ['extra-plan-bootstrap', 'tool:read'])
checkTrue('P3 HP0 无顶层 read、无 SDK/Cordis，contexts 清空', !hpMain.tools.some((tool) => tool.name === 'read') && !hpMain.sections.some((section) => section.name === 'tools:sdk' || section.name === 'tool:cordis') && Array.isArray(hpMain.contexts) && hpMain.contexts.length === 0)
// P4 的文案正文契约由下方 P4a 的 hintReadOk 结构化判据覆盖，不再单设逐字等值断言。
checkTrue('P4a HP0 tool:read 含核心要素（tools.read/file_path/run_code）且不含官方骨架与宿主原文',
  hintReadOk(hpReadText) && !hpReadText.includes('Use the read tool') && !CORDIS_PRESENTATION_TOOLS.some((name) => hpReadText.includes(name)))
checkTrue('P4b HP0 tool:read 不是宿主直通骨架文本（不含「Use the read tool」且不等于直通夹具）', hpReadText !== HOST_READ_FIXTURE && !hpReadText.includes('Use the read tool'))
const hpPlanner = { ...ptcBootAgent, session: { ...ptcBootAgent.session, header: { id: 'ptc-boot-planner', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', cwd: 'C:/work', agentPreset: PLANNER_PRESET }, snapshotEvents: () => [DESC] } }
const hpPlannerAssembly = await assemble(harnessBoot, hpPlanner, [{ name: 'run_code' }], ptcBootSections)
check('P5 HP0 planner sections 恰为 persona/read 两项（宿主 tools:ptc-only 段已停用）', hpPlannerAssembly.sections.map((section) => section.name), ['extra-plan-bootstrap', 'tool:read'])
checkTrue('P6 HP0 planner 仍只暴露 run_code', hpPlannerAssembly.tools.map((tool) => tool.name).join('|') === 'run_code')
// 0.2.2 已删 tools.modeFor 与 sdkSchemas：ptc 轮判据由宿主 tools:ptc-only 段驱动；宿主 tools 服务缺失或退化时 toolSdkSchemasOf 必须返回 undefined 且不抛错。
checkTrue('HP0 夹具不再提供 modeFor 时 ptc 轮仍判 ptc（tools:ptc-only 段驱动）', hpMain.tools.map((tool) => tool.name).join('|') === 'run_code' && sectionNames(hpMain).join('|') === 'extra-plan-bootstrap|tool:read' && sectionNames(hpPlannerAssembly).join('|') === 'extra-plan-bootstrap|tool:read')
const noToolsCases = [
  { id: 'no-tools-service', get: () => undefined },
  { id: 'stripped-tools', get: (name) => (name === 'tools' ? {} : undefined) },
  { id: 'throwing-tools', get: (name) => { if (name === 'tools') throw new Error('tools service down'); return undefined } },
].map((c) => ({ session: { header: { id: c.id } }, options: {}, ctx: { get: c.get } }))
// 三用例逐个记录结果（undefined / unexpected / threw），全为 undefined 才算通过：抛错的用例不再靠 slice(0,2) 漏检。
const noToolsOutcomes = noToolsCases.map((agent) => {
  try {
    const schemas = toolSdkSchemasOf(agent)
    return schemas === undefined ? 'undefined' : 'unexpected:' + JSON.stringify(schemas)
  } catch (error) {
    return 'threw:' + String(error !== null && error !== undefined && error.message !== undefined ? error.message : error)
  }
})
checkTrue('回退链：tools 服务缺失/退化/抛错三用例均返回 undefined 且不抛错 [' + noToolsOutcomes.join(' | ') + ']', noToolsOutcomes.every((outcome) => outcome === 'undefined'))

// ── ⑨b 变量② bootstrapReadHint：显式覆盖生效 / 空串与非字符串回退内置默认 ──
// 覆盖语义 = 只改模型可见副本的 tool:read text，宿主注册表与段名/透传均不动。
{
  const HINT_READ_EXPLICIT = '显式覆盖：在 run_code 程序里调用 tools.read({ file_path })；file_path 必填，offset 默认 1，limit 默认 2000，返回带行号的 lines。'
  const explicitHarness = makeHarness({ anchoredBootstrap: true, bootstrapReadHint: HINT_READ_EXPLICIT })
  const explicitAssembly = await assemble(explicitHarness, ptcBootAgent, [{ name: 'run_code' }], ptcBootSections)
  const explicitText = sectionText(explicitAssembly, 'tool:read')
  check('V2-1 显式 cfg.bootstrapReadHint 覆盖生效（HP tool:read 逐字等于该值）', explicitText, HINT_READ_EXPLICIT)
  checkTrue('V2-2 显式覆盖时段名与透传不变：sections 恰 persona/read、tools 仍 [run_code]、宿主 tools:ptc-only 不再下发',
    sectionNames(explicitAssembly).join('|') === 'extra-plan-bootstrap|tool:read'
    && explicitAssembly.tools.map((tool) => tool.name).join('|') === 'run_code'
    && !sectionNames(explicitAssembly).includes('tools:ptc-only')
    && sectionText(explicitAssembly, 'extra-plan-bootstrap') === 'You are a helpful software engineer assistant.')
  const emptyHarness = makeHarness({ anchoredBootstrap: true, bootstrapReadHint: '' })
  const emptyText = sectionText(await assemble(emptyHarness, ptcBootAgent, [{ name: 'run_code' }], ptcBootSections), 'tool:read')
  const nonStringHarness = makeHarness({ anchoredBootstrap: true, bootstrapReadHint: 42 })
  const nonStringText = sectionText(await assemble(nonStringHarness, ptcBootAgent, [{ name: 'run_code' }], ptcBootSections), 'tool:read')
  // 回退语义改为结构判据（不再保存内置文案副本）：回退值与「未配置」实例同源，且满足 hintReadOk。
  checkTrue('V2-3 空串 bootstrapReadHint → 回退内置默认文案（与未配置实例同源且满足 hint 判据）', emptyText !== '' && emptyText === hpReadText && hintReadOk(emptyText))
  checkTrue('V2-4 非字符串 bootstrapReadHint → 回退内置默认文案（与未配置实例同源且满足 hint 判据）', nonStringText === hpReadText && hintReadOk(nonStringText))
  checkTrue('V2-5 四个实例互不影响（默认/显式/空串/非字符串各自独立）', hintReadOk(hpReadText) && explicitText === HINT_READ_EXPLICIT && emptyText !== HINT_READ_EXPLICIT && nonStringText !== HINT_READ_EXPLICIT && emptyText === nonStringText)
}
{
  const emptyBoot = await assemble(harnessBoot, mainAgent, [{ name: 'read' }, { name: 'glob' }])
  check('P7 无 shell 无 run_code → 跳过（tools 原样）', Array.isArray(emptyBoot.tools) ? emptyBoot.tools.map((t) => t.name).sort() : null, ['glob', 'read'])
  check('P8 无 shell 无 run_code → sections 原样（未注入 persona）', emptyBoot.sections, [])
}
{
  // v6 P19：tools 缺失（真实宿主形态：宿主 waterfall 输入 assembly 不含 tools）→ 只跳过 tools 过滤、仍投影 native sections。
  const noToolsPersona = 'You are a helpful software engineer assistant.'
  const noToolsAssembly = await harnessBoot['system-prompt/assemble'][0](null, { agent: mainAgent }, async () => ({ sections: [], contexts: [] }))
  check('P19 tools 缺失（真实宿主形态）→ native sections 恰 [extra-plan-bootstrap]', Array.isArray(noToolsAssembly.sections) ? noToolsAssembly.sections.map((section) => section.name) : null, ['extra-plan-bootstrap'])
  check('P19b tools 缺失形态唯一段文本恰为 bootstrapPersona', Array.isArray(noToolsAssembly.sections) && noToolsAssembly.sections.length === 1 ? noToolsAssembly.sections[0].text : null, noToolsPersona)
  check('P19c tools 缺失形态 contexts 为空', Array.isArray(noToolsAssembly.contexts) ? noToolsAssembly.contexts : null, [])
  const noToolsText = Array.isArray(noToolsAssembly.sections) ? noToolsAssembly.sections.map((section) => (section !== null && typeof section === 'object' && typeof section.text === 'string' ? section.text : '')).join('\n') : ''
  checkTrue('P19d tools 缺失形态 sections 全文不含完整 persona 等禁止串（防回潮）', ['You are an AI agent powered by DeepSeek Harness', '按需规划模式', 'E1 探查链', 'mcp__chrome-devtools-mcp', 'tools:sdk', 'run_code 调用 read 示例'].every((word) => !noToolsText.includes(word)))
}
{
  // 两轮同口径：native 轮目录无 run_code、ptc 轮目录含 run_code；anchored keep 均为 shells+read。
  const nativeRoundMain = await assemble(harnessBoot, mainAgent, [{ name: 'read' }, { name: 'pwsh' }, { name: 'run_code' }, { name: 'write' }])
  check('P9 有 shell 目录 run_code 仍被滤掉（keep=shells+read 现状保持）', Array.isArray(nativeRoundMain.tools) ? nativeRoundMain.tools.map((t) => t.name).sort() : null, ['pwsh', 'read'])
  // 只断段名与条数：persona 正文不再复制进断言（内容由 assembly 行为层与 F 段判据覆盖）。
  check('P10 有 shell 目录 sections 仍为极简 persona 单条（段名+条数）', Array.isArray(nativeRoundMain.sections) ? nativeRoundMain.sections.map((section) => section.name) : null, ['extra-plan-bootstrap'])
}
{
  const ptcExecutor = await assemble(harnessBoot, executor, [{ name: 'run_code' }])
  check('P11 PTC executor 不引导（tools 原样 [run_code]）', Array.isArray(ptcExecutor.tools) ? ptcExecutor.tools.map((t) => t.name) : null, ['run_code'])
{
  // v5 F 相隐藏面断言：native F 恰 pwsh+read、sections 恰 [extra-plan-bootstrap] 且文本=bootstrapPersona、禁止文案防回潮；PTC F 保持 persona+tool:read 手写示例（P2/P5/P10 回归保护）。
  const F_PERSONA = 'You are a helpful software engineer assistant.'
  const fDir = [{ name: 'read' }, { name: 'pwsh' }, { name: 'run_code' }, { name: 'save_plan' }, { name: 'save_probe' }, { name: 'glob' }]
  const fAssembly = await assemble(harnessBoot, mainAgent, fDir)
  check('P12 native F 工具恰 pwsh+read（save_plan/save_probe/run_code/glob 全被滤掉）', Array.isArray(fAssembly.tools) ? fAssembly.tools.map((t) => t.name).sort() : null, ['pwsh', 'read'])
  check('P13 native F sections 段名恰 [extra-plan-bootstrap]', Array.isArray(fAssembly.sections) ? fAssembly.sections.map((s) => s.name) : null, ['extra-plan-bootstrap'])
  check('P14 native F 唯一段文本恰为 bootstrapPersona', Array.isArray(fAssembly.sections) && fAssembly.sections.length === 1 ? fAssembly.sections[0].text : null, F_PERSONA)
  const fText = Array.isArray(fAssembly.sections) ? fAssembly.sections.map((s) => (s !== null && typeof s === 'object' && typeof s.text === 'string' ? s.text : '')).join('\n') : ''
  const FORBIDDEN = ['You are an AI agent powered by DeepSeek Harness', '按需规划模式', 'E1 探查链', 'mcp__chrome-devtools-mcp', 'tools:sdk', 'tool:read', 'run_code 调用 read 示例', 'ask_user_question']
  checkTrue('P15 native F sections 全文不含宿主身份段/完整 persona/MCP 名/SDK/read 示例/ask 提示（防回潮）', FORBIDDEN.every((word) => !fText.includes(word)))
  const ptcSections = [{ name: 'tools:ptc-only', text: 'ptc' }]
  const ptcAssembly = await assemble(harnessBoot, mainAgent, [{ name: 'run_code' }], ptcSections)
  check('P16 PTC F 回归：sections 恰 [extra-plan-bootstrap, tool:read]', Array.isArray(ptcAssembly.sections) ? ptcAssembly.sections.map((s) => s.name) : null, ['extra-plan-bootstrap', 'tool:read'])
  const ptcReadText = sectionText(ptcAssembly, 'tool:read')
  checkTrue('P17 PTC F 回归：tool:read 为手写示例（非空且满足 hint 判据）', typeof ptcReadText === 'string' && ptcReadText !== '' && hintReadOk(ptcReadText))
  checkTrue('P18 PTC F 回归：persona 文本不变且工具仍仅 run_code', sectionText(ptcAssembly, 'extra-plan-bootstrap') === F_PERSONA && Array.isArray(ptcAssembly.tools) && ptcAssembly.tools.map((t) => t.name).join('|') === 'run_code')
}
}


// ── ⑩b ASK 系列：主会话组判定不做 ask 静态返回链证明，裸调用/赋值/消费/包装/别名/动态访问一律 allow ─────────────
const askReturnRunCases = [
  ['R-ASK1 裸 await ask → allow', 'await tools.ask_user_question({})'],
  ['R-ASK2 只赋值不返回 → allow', 'const q = await tools.ask_user_question({})'],
  ['R-ASK3 console.log 消费 → allow', 'console.log(await tools.ask_user_question({}))'],
  ['R-ASK4 .then 包装 → allow', 'return await tools.ask_user_question({}).then((x) => x)'],
  ['R-ASK5 工具别名 → allow', 'const ask = tools.ask_user_question; return await ask({})'],
  ['R-ASK6 动态工具访问 → allow', "const name = 'ask_user_question'; return await tools[name]({})"],
  ['R-ASK6b const read 动态工具访问 → allow', "const name = 'read'; return await tools[name]({ file_path: 'x' })"],
  ['R-ASK6c 未知动态工具名 → allow', "const name = toolName; return await tools[name]({})"],
  ['R-ASK6e 参数遮蔽动态访问 → allow', "const invoke = (name) => tools[name]({}); return await invoke('read')"],
  ['R-ASK6f 注释伪 const 动态访问 → allow', "// const name = 'read'\nreturn await tools[name]({ file_path: 'x' })"],
  ['R-ASK6g const 拼接动态访问 → allow', "const name = 're' + 'ad'; return await tools[name]({ file_path: 'x' })"],
  ['R-ASK6h 方括号拼接动态访问 → allow', "return await tools['re' + 'ad']({ file_path: 'x' })"],
  ['R-ASK6i 转义名动态访问 → allow', "const name = '\\x72ead'; return await tools[name]({ file_path: 'x' })"],
  ['R-ASK6j MCP静态单引号连字符名 → allow', "return await tools['mcp__chrome-devtools-mcp__list_pages']({})"],
  ['R-ASK6k MCP静态双引号且右括号后注释 → allow', 'return await tools["mcp__chrome-devtools-mcp__list_pages"] /* comment */ ({})'],
  ['R-ASK6l MCP静态名动态参数 → allow', 'return await tools["mcp__chrome-devtools-mcp__take_snapshot"]({ query: args })'],
  ['R-ASK6d ask 的动态参数对象 → allow', "const args = getArgs(); return await tools.ask_user_question(args)"],
  ['R-ASK7 直接 return-await → allow', 'return await tools.ask_user_question({})'],
  ['R-ASK8 单变量 JSON.stringify → allow', 'const q = await tools.ask_user_question({}); return JSON.stringify({ question: q })'],
  ['R-ASK8b 单变量直接 return → allow', 'const q = await tools.ask_user_question({}); return q'],
]
for (const [label, code] of askReturnRunCases) {
  r = preExecute(harness, noneMain, 'run_code', { code, description: label })
  checkTrue(label, r.kind === 'allow')
}

// 两条输入只测试静态闸门和合成重入，不提交嵌套脚本。
const nestedAskInnerCode = 'await tools.ask_user_question({})'
const nestedAskLevelOneCode = 'await tools.run_code({ "code": ' + JSON.stringify(nestedAskInnerCode) + ' })'
const nestedAskOuterCode = 'await tools.run_code({ "code": ' + JSON.stringify(nestedAskLevelOneCode) + ' })'
let rAskOuterNext = 0
r = preExecute(harness, noneMain, 'run_code', { code: nestedAskOuterCode, description: '嵌套输入' }, undefined, () => { rAskOuterNext += 1 })
checkTrue('R-ASK9 静态内层不支持且不派发', r.kind === 'deny' && String(r.reason).includes('run_code 不支持脚本套脚本') && rAskOuterNext === 0)
r = preExecute(harness, noneMain, 'run_code', { code: nestedAskInnerCode, description: '嵌套 ask 实际内层' }, { rootCallId: 'nested-ask-root', parent: Symbol('nested-ask-parent') })
checkTrue('R-ASK10 合成带 parent 的裸 await ask 重入 → allow', r.kind === 'allow')

// ── ⑪ UC 系列:runCodeCatchGateReason 纯函数（多调用容错硬闸门，任务1/3） ──
checkTrue('UC1 ≥2 无保护→拒', (() => { const got = runCodeCatchGateReason("await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })"); return typeof got === 'string' && got.includes('run_code 内 2 个工具调用未全部独立容错') && got.includes('已保护 0 个') })())
checkTrue('UC2 独立 try 全覆盖→null', runCodeCatchGateReason("try { await tools.read({ file_path: 'x' }) } catch (e) {}\ntry { await tools.read({ file_path: 'y' }) } catch (e) {}") === null)
checkTrue('UC3 allSettled→拒（只认逐点 try/catch）', (() => { const got = runCodeCatchGateReason("const r = await Promise.allSettled([tools.read({ file_path: 'x' }), tools.read({ file_path: 'y' })])"); return typeof got === 'string' && got.includes('未全部独立容错') && got.includes('已保护 0 个') })())
checkTrue('UC4 .catch 链→拒（只认逐点 try/catch）', (() => { const got = runCodeCatchGateReason("await tools.read({ file_path: 'x' }).catch(() => {})\nawait tools.read({ file_path: 'y' }).catch(() => {})"); return typeof got === 'string' && got.includes('未全部独立容错') && got.includes('已保护 0 个') })())
checkTrue('UC5 部分保护→拒', (() => { const got = runCodeCatchGateReason("try { await tools.read({ file_path: 'x' }) } catch (e) {}\nawait tools.read({ file_path: 'y' })"); return typeof got === 'string' && got.includes('已保护 1 个') })())
checkTrue('UC6 单调用→null', runCodeCatchGateReason("await tools.read({ file_path: 'x' })") === null)
checkTrue('UC7 裸写+单调用→null', runCodeCatchGateReason("await writeFileSync('x', '1'); await tools.read({ file_path: 'y' })") === null)
checkTrue('UC8 动态 tools[var] 计数→触发', (() => { const got = runCodeCatchGateReason("await tools.read({ file_path: 'x' })\nconst fn = 'glob'\nawait tools[fn]({ pattern: '**/*.md' })"); return typeof got === 'string' && got.includes('run_code 内 2 个工具调用未全部独立容错') })())
checkTrue('UC9 单 try 包 2 调用→拒', (() => { const got = runCodeCatchGateReason("try { await tools.read({ file_path: 'x' }); await tools.read({ file_path: 'y' }) } catch (e) {}"); return typeof got === 'string' && got.includes('已保护 0 个') })())
checkTrue('UC10 动态+.catch→拒（只认逐点 try/catch）', (() => { const got = runCodeCatchGateReason("await tools.read({ file_path: 'x' }).catch(() => {})\nconst fn = 'glob'\nawait tools[fn]({ pattern: '**/*.md' }).catch(() => {})"); return typeof got === 'string' && got.includes('未全部独立容错') && got.includes('已保护 0 个') })())
const uc11Inner = JSON.stringify({ code: 'await tools.read({}); await tools.glob({})' })
const uc11Root = 'await tools.run_code(' + uc11Inner + ')'
checkTrue('UC11 仅扫根，不把参数源码列入容错', runCodeCatchGateReason(uc11Root) === null)
checkTrue('UC12 同根两点仍必须逐点保护', runCodeCatchGateReason(uc11Root + '\nawait tools.read({})')?.includes('run_code 内 2 个工具调用未全部独立容错') && runCodeCatchGateReason('try { ' + uc11Root + ' } catch (e) {}\ntry { await tools.read({}) } catch (e) {}') === null)
checkTrue('UC13 注释/字符串内 tools.x 不计数→null', runCodeCatchGateReason("const s = 'tools.read({ file_path: 1 })'\n// tools.write({})\nawait tools.glob({ pattern: '**/*.md' })") === null)
checkTrue("UC14 tools['read'] 字面量方括号计数→触发", (() => { const got = runCodeCatchGateReason("await tools['read']({ file_path: 'x' })\nawait tools['read']({ file_path: 'y' })"); return typeof got === 'string' && got.includes('run_code 内 2 个') })())
checkTrue('UC14b MCP同名同参两调用计数→触发且真实name不丢', (() => { const got = runCodeCatchGateReason("await tools['mcp__chrome-devtools-mcp__list_pages']({})\nawait tools['mcp__chrome-devtools-mcp__list_pages']({})"); return typeof got === 'string' && got.includes('run_code 内 2 个') })())
checkTrue('UC15 probeDisposalWarning(0)→null 且 (2)→含「2 个记录未通过计数回退路径认领」与「委派方会话销毁时」（T5 文案中性化，不再硬编码「规划子代理会话销毁」）', probeDisposalWarning(0) === null && (() => { const got = probeDisposalWarning(2); return typeof got === 'string' && got.includes('2 个记录未通过计数回退路径认领') && got.includes('委派方会话销毁时') && got.includes('不能判断探查者是否已启动或后台任务是否已取消') && !got.includes('级联取消') })())
checkTrue('UC16 runcodeCatchGate:false → null（开关关纯函数）', runCodeGroupDenyReason(undefined, { name: 'run_code', arguments: { code: "await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })" } }, { kind: 'main' }, { runcodeCatchGate: false, gateRuntime }) === null)
checkTrue('UC17 显式 runcodeCatchGate:true → 拒且含「未全部独立容错」', (() => { const got = runCodeGroupDenyReason(undefined, { name: 'run_code', arguments: { code: "await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })" } }, { kind: 'main' }, { runcodeCatchGate: true, gateRuntime }); return typeof got === 'string' && got.includes('未全部独立容错') })())
checkTrue('UC18 safe 包装→拒（只认逐点 try/catch）', (() => { const got = runCodeCatchGateReason("const safe = (p) => p.catch((e) => ({ _error: String(e).slice(0, 200) }))\nawait safe(tools.read({ file_path: 'x' }))\ntry { await tools.read({ file_path: 'y' }) } catch (e) {}"); return typeof got === 'string' && got.includes('已保护 1 个') })())
checkTrue('UC19 safe 实参含 2 调用点 → 拒且含「已保护 0 个」', (() => { const got = runCodeCatchGateReason("const safe = (p) => p.catch((e) => ({ _error: String(e).slice(0, 200) }))\nawait safe(tools.read({ file_path: 'x' }).then(() => tools.read({ file_path: 'y' })))"); return typeof got === 'string' && got.includes('已保护 0 个') })())
checkTrue('UC20 空转 safe (p=>p) → 拒且含「已保护 0 个」', (() => { const got = runCodeCatchGateReason("const safe = (p) => p\nawait safe(tools.read({ file_path: 'x' }))\nawait tools.read({ file_path: 'y' })"); return typeof got === 'string' && got.includes('已保护 0 个') })())
checkTrue('UC21 非白名单包装（花括号 body）→ 拒且含「已保护 0 个」', (() => { const got = runCodeCatchGateReason("const wrap = (p) => { return p.catch((e) => ({})) }\nawait wrap(tools.read({ file_path: 'x' }))\nawait tools.read({ file_path: 'y' })"); return typeof got === 'string' && got.includes('已保护 0 个') })())
checkTrue('UC22 命名任意→拒（只认逐点 try/catch）', (() => { const got = runCodeCatchGateReason("const guard = (p) => p.catch((e) => ({ _error: String(e).slice(0, 200) }))\nawait guard(tools.read({ file_path: 'x' }))\ntry { await tools.read({ file_path: 'y' }) } catch (e) {}"); return typeof got === 'string' && got.includes('已保护 1 个') })())
checkTrue('UC23 嵌套 safe→拒（只认逐点 try/catch）', (() => { const got = runCodeCatchGateReason("const safe = (p) => p.catch((e) => ({ _error: String(e).slice(0, 200) }))\nawait safe(safe(tools.read({ file_path: 'x' })))\ntry { await tools.read({ file_path: 'y' }) } catch (e) {}"); return typeof got === 'string' && got.includes('已保护 1 个') })())
checkTrue('UC24 教学文案只讲逐点 try/catch', (() => { const got = runCodeCatchGateReason("await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })"); return typeof got === 'string' && got.includes('请给每个调用点各写一个独立 try/catch') && got.includes('写法示例：try { inspect(await tools.read({ file_path: "x" })) } catch (e) { inspect(String(e)) }') })())
checkTrue('UC25 runCodeSiteCount：2 调用→2 / 只计根站点→2', runCodeSiteCount("await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })") === 2 && runCodeSiteCount(String.raw`await tools.run_code({ "code": "await tools.read({ file_path: 'a' })\nawait tools.read({ file_path: 'b' })" })\nawait tools.read({ file_path: 'c' })`) === 2)
checkTrue('UC26 isRunCodeSubCall：parent→true / sub:true→true / 普通→false', isRunCodeSubCall({ parent: Symbol('p') }) === true && isRunCodeSubCall({ sub: true }) === true && isRunCodeSubCall({ name: 'read' }) === false)

// ── ⑫ R87-R93：多调用容错硬闸门监听器级（任务3） ──
r = preExecute(harnessCatchOn, noneMain, 'run_code', { code: "await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })", description: 'UC1 同款' })
checkTrue('R87 runcodeCatchGate:true 主会话 none 态多调用无容错 → deny 且含「未全部独立容错」', r.kind === 'deny' && String(r.reason).includes('未全部独立容错'))
r = preExecute(harness, noneMain, 'run_code', { code: "const r = await Promise.allSettled([tools.read({ file_path: 'x' }), tools.read({ file_path: 'y' })])", description: 'UC3 同款' })
checkTrue('R88 主会话 none 态 allSettled → allow', r.kind === 'allow')
r = preExecute(harnessCatchOn, plannerAgent, 'run_code', { code: "await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })", description: 'UC1 同款' })
checkTrue('R89 runcodeCatchGate:true planner 多调用无容错 → deny 且含「未全部独立容错」', r.kind === 'deny' && String(r.reason).includes('未全部独立容错'))
await assemble(harnessCatchOn, probeAgent, [{ name: 'read' }, { name: 'glob' }, { name: 'grep' }, { name: 'pwsh' }, { name: 'save_probe' }])
r = preExecute(harnessCatchOn, probeAgent, 'run_code', { code: "await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })", description: 'UC1 同款' })
checkTrue('R90 runcodeCatchGate:true probe（只读 child）多调用无容错 → deny 且含「未全部独立容错」', r.kind === 'deny' && String(r.reason).includes('未全部独立容错'))
r = preExecute(harnessCatchOn, executor, 'run_code', { code: "await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })", description: 'UC1 同款' })
checkTrue('R92 runcodeCatchGate:true executor 多调用无容错 → allow（执行者豁免）', r.kind === 'allow')
r = preExecute(harnessCatchOn, noneMain, 'run_code', { code: "await tools.run_code({ \"code\": \"await tools.read({ file_path: 'x' })\" })\nawait tools.read({ file_path: 'y' })", description: 'UC11 同款' })
checkTrue('R93 容错开启仍明确拒绝静态内层，不展开为内部诊断', r.kind === 'deny' && String(r.reason).includes('run_code 不支持脚本套脚本') && String(r.reason).includes('run_code 内 2 个工具调用未全部独立容错'))

// ── ⑬ R94-R99：job_output 等待策略与重复读取 ──
r = preExecute(harness, plannerAgent, 'job_output', { job_id: 'j1', wait: true })
checkTrue('R94 planner job_output wait → deny 且含「job_output 禁止带 wait: true」', r.kind === 'deny' && String(r.reason).includes('job_output 禁止带 wait: true'))
r = preExecute(harness, reviewer, 'job_output', { job_id: 'j1', wait: true })
checkTrue('R95 reviewer job_output wait → deny 且含「job_output 禁止带 wait: true」', r.kind === 'deny' && String(r.reason).includes('job_output 禁止带 wait: true'))
r = preExecute(harness, plannerAgent, 'job_output', { job_id: 'j1' })
checkTrue('R96 planner job_output 正常 → allow', r.kind === 'allow')
r = preExecute(harness, plannerAgent, 'job_output', { job_id: 'j1' })
checkTrue('R96b planner 同 job 再读允许', r.kind === 'allow')
r = preExecute(harness, plannerAgent, 'job_output', { job_id: 'j2' })
checkTrue('R96c planner 不同 job → allow', r.kind === 'allow')
r = preExecute(harness, probeAgent, 'job_output', { job_id: 'j1' })
checkTrue('R97 probeAgent job_output 正常 → allow', r.kind === 'allow')
r = preExecute(harness, executor, 'job_output', { job_id: 'j1', wait: true })
checkTrue('R98 executor job_output wait → allow（执行者豁免保持）', r.kind === 'allow')
r = preExecute(harness, plannerAgent, 'run_code', joCode)
checkTrue('R99 planner run_code 组内 job_output wait → deny 且含「job_output 禁止带 wait: true」', r.kind === 'deny' && String(r.reason).includes('job_output 禁止带 wait: true'))
{
  const budgetBeforeLast = [umE(), ...budgetEvents.slice(0, -2)]
  const current = [...budgetBeforeLast]
  const boundaryPlanner = childAgent('planner-job-budget-boundary', PLANNER_PRESET, () => current)
  const job = { job_id: 'fixture-job-budget' }
  const jobGroup = { code: 'await tools.job_output(' + JSON.stringify(job) + ')', description: 'mock job output' }
  const grouped = (agent, extras) => preExecute(harness, agent, 'run_code', jobGroup, extras)
  checkTrue('R96d 额度 B-1：省略等待、显式 false 及外层脚本均通过', [preExecute(harness, boundaryPlanner, 'job_output', job), preExecute(harness, boundaryPlanner, 'job_output', { ...job, wait: false }), grouped(boundaryPlanner)].every(x => x.kind === 'allow'))
  current.push(callE('job_output', 'jo-last'), okE('jo-last', 'mock'))
  const limited = preExecute(harness, boundaryPlanner, 'job_output', job)
  const limitedRead = preExecute(harness, boundaryPlanner, 'read', {})
  const limitedGroup = grouped(boundaryPlanner)
  checkTrue('R96e 同一作业成功配对达 B：job_output 与 read 共用通用拒因，普通脚本满额拒', limited.kind === 'deny' && limited.reason === budgetExhaustedText && limitedRead.kind === 'deny' && limitedRead.reason === limited.reason && limitedGroup.kind === 'deny' && String(limitedGroup.reason).includes(budgetExhaustedText))
  const wait = preExecute(harness, boundaryPlanner, 'job_output', { ...job, wait: true })
  checkTrue('R96f 满额等待优先；白名单两项仍可调用', wait.kind === 'deny' && String(wait.reason).includes('禁止带 wait: true') && !String(wait.reason).includes(budgetExhaustedText) && ['save_plan', 'edit_plan_draft'].every(name => preExecute(harness, boundaryPlanner, name, {}).kind === 'allow'))
  const realMember = preExecute(harness, boundaryPlanner, 'job_output', job, { parent: Symbol('fixture-member'), rootCallId: 'fixture-job-root' })
  const missingMemberRoot = preExecute(harness, boundaryPlanner, 'job_output', job, { parent: Symbol('fixture-member') })
  checkTrue('R96g 已准入成员不再扣轮级额度，仍要求实例身份', realMember.kind === 'allow' && missingMemberRoot.kind === 'deny')
  const systemNotice = { type: 'user/message', data: { source: { kind: 'plugin:fixture' } } }
  current.push(systemNotice)
  checkTrue('R96h 系统事件不重置额度，新用户或续轮锚点重置', preExecute(harness, boundaryPlanner, 'job_output', job).kind === 'deny' && ['user', 'agent-message'].every(kind => {
    const restart = childAgent('planner-budget-anchor-' + kind, PLANNER_PRESET, () => [...current, { type: 'user/message', data: { source: { kind } } }])
    return preExecute(harness, restart, 'job_output', job).kind === 'allow'
  }))
  const failed = okE('jo-failed', 'mock')
  failed.data.message.isError = true
  const onlyContainer = [...budgetBeforeLast, systemNotice, callE('job_output', 'jo-failed'), failed, callE('read', 'unpaired'), callE('run_code', 'root-success'), okE('root-success', 'mock')]
  checkTrue('R103b 只计成功外层一次，不计失败、未配对或通知', decisions.toolCallsSinceUser(onlyContainer, decisions.FREE_TOOLS) === DEFAULT_EXPLORE_BUDGET)
}

// ── ⑬b job_kill 保留给宿主取消后台作业，不受本插件路线限制 ──────────────
const jkArgs = { job_id: 'fixture-job', reason: '模拟授权透传，不停止真实作业' }
const jkCode = { code: 'await tools.job_kill(' + JSON.stringify(jkArgs) + ')', description: 'job_kill 成员' }
for (const [label, agent] of [['none', noneMain], ['main', mainRouteMain], ['plan', planMain], ['executor', executorReadyMain], ['channel-error', gateChannelErrorMain]]) {
  const direct = preExecute(harness, agent, 'job_kill', jkArgs)
  const group = preExecute(harness, agent, 'run_code', jkCode)
  checkTrue('job_kill ' + label + '：直呼与 run_code 均交宿主', direct.kind === 'allow' && group.kind === 'allow')
}

// ── ⑭d 可变事件流 tool-jobs 作业输出重复读取 ──────────────────────
{
  const sharedEvents = []
  const mutableMain = {
    session: { header: { id: 'mutable-main', cwd: 'C:/work' }, snapshotEvents: () => sharedEvents },
    options: {},
    ctx: undefined,
  }
  // 首次 job_output j1 → allow
  r = preExecute(harness, mutableMain, 'job_output', { job_id: 'j1' })
  checkTrue('TJ1 可变事件流 job_output j1 首次 → allow', r.kind === 'allow')
  // 作业无须等待通知也可再次读取。
  r = preExecute(harness, mutableMain, 'job_output', { job_id: 'j1' })
  checkTrue('TJ2 暂无通知也可再次读取', r.kind === 'allow')
  // 注入 tool-jobs 完成通知事件
  sharedEvents.push({
    type: 'user/message',
    data: {
      // dsh-tool-jobs 的完成通知源为 { kind:'tool-jobs', form:'notice' }（旧 plugin 兜底 kind 已废）。
      id: 'tj-j1-notice',
      role: 'user',
      source: { kind: 'tool-jobs', form: 'notice' },
      content: [{ type: 'text', text: 'background job j1 (subagent: test) finished [status: completed]. Read its output with job_output.' }],
    },
  })
  // 通知到达不改变 job_output 的放行规则。
  r = preExecute(harness, mutableMain, 'job_output', { job_id: 'j1' })
  checkTrue('TJ3 可变事件流 tool-jobs 通知后 job_output j1 → allow', r.kind === 'allow')
}

// ── ⑭f 列表治理：list_agents 同锚点防轮询 + 双通道重置（v0.4.0） ──
{
  const sharedEvents = []
  const mutableMain2 = { session: { header: { id: 'mutable-main-2', cwd: 'C:/work' }, snapshotEvents: () => sharedEvents }, options: {}, ctx: undefined }
  // 首次放行（隐式验证 recordPollGuardCall 生效）
  r = preExecute(harness, mutableMain2, 'job_list', {})
  checkTrue('PG1 job_list 首次 → allow（recordPollGuardCall 生效）', r.kind === 'allow')
  r = preExecute(harness, mutableMain2, 'job_list', {})
  checkTrue('PG2 job_list 同轮第二次 → allow', r.kind === 'allow')
  r = preExecute(harness, mutableMain2, 'list_agents', {})
  checkTrue('PG3 list_agents 首次 → allow（不同工具独立计数）', r.kind === 'allow')
  r = preExecute(harness, mutableMain2, 'list_agents', {})
  checkTrue('PG4 list_agents 同轮第二次 → deny 且含同文案', r.kind === 'deny' && String(r.reason).includes('禁止轮询子代理状态，停止操作并等待子代理通知'))
  // 重置通道①：注入新 user 消息（锚点变化清整表）
  sharedEvents.push({ type: 'user/message', data: { id: 'pg-user-anchor', role: 'user', source: { kind: 'user' }, content: [] } })
  r = preExecute(harness, mutableMain2, 'job_list', {})
  checkTrue('PG5 新 user 消息锚点后 job_list → allow', r.kind === 'allow')
  r = preExecute(harness, mutableMain2, 'list_agents', {})
  checkTrue('PG6 锚点重置后 list_agents → allow（清整表）', r.kind === 'allow')
  // 同轮第二次再拒
  r = preExecute(harness, mutableMain2, 'list_agents', {})
  checkTrue('PG7 锚点重置后同轮 list_agents 第二次 → deny 且含同文案', r.kind === 'deny' && String(r.reason).includes('禁止轮询子代理状态，停止操作并等待子代理通知'))
  // tool-jobs 通知解锁两种列表，不要求读过该作业。
  sharedEvents.push({ type: 'user/message', data: { id: 'pg-jx-notice', role: 'user', source: { kind: 'tool-jobs', form: 'notice' }, content: [{ type: 'text', text: 'background job jx (subagent: test) finished [status: completed]. Read its output with job_output.' }] } })
  r = preExecute(harness, mutableMain2, 'list_agents', {})
  checkTrue('PG8 tool-jobs 通知后 list_agents → allow（清 pollGuard）', r.kind === 'allow')
}

// ── ⑭g claimed 实时主入口：pre-durable 时序、幂等、隔离、坏输入与组拒副作用 ──
{
  const sharedEvents = []
  const claimedMain = { session: { header: { id: 'claimed-main', cwd: 'C:/work' }, snapshotEvents: () => sharedEvents }, options: {}, ctx: undefined }
  const noticeOf = (jobId, noticeId) => ({
    id: noticeId,
    role: 'user',
    source: { kind: 'tool-jobs', form: 'notice' },
    content: [{ type: 'text', text: 'background job ' + jobId + ' (subagent: test) finished [status: completed]. Read its output with job_output.' }],
  })
  const currentNotice = noticeOf('j3', 'current-notice')

  // pre-durable 预热：没有 push user/message，三类工具均首调 allow、后两调 deny。
  r = preExecute(harness, claimedMain, 'job_output', { job_id: 'j3' })
  const claimedWarmOutputFirst = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_output', { job_id: 'j3' })
  const claimedWarmOutputSecond = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_output', { job_id: 'j3' })
  const claimedWarmOutputThird = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_list', {})
  const claimedWarmListFirst = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_list', {})
  const claimedWarmListSecond = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_list', {})
  const claimedWarmListThird = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'list_agents', {})
  const claimedWarmAgentsFirst = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'list_agents', {})
  const claimedWarmAgentsSecond = r.kind === 'deny' && String(r.reason).includes('禁止轮询子代理状态，停止操作并等待子代理通知')
  r = preExecute(harness, claimedMain, 'list_agents', {})
  const claimedWarmAgentsThird = r.kind === 'deny' && String(r.reason).includes('禁止轮询子代理状态，停止操作并等待子代理通知')
  checkTrue('CN1 无 durable：作业可重复读，job_list 三次均放行，list_agents 各允许一次', claimedWarmOutputFirst && claimedWarmOutputSecond && claimedWarmOutputThird && claimedWarmListFirst && claimedWarmListSecond && claimedWarmListThird && claimedWarmAgentsFirst && claimedWarmAgentsSecond && claimedWarmAgentsThird)
  checkTrue('CN2 claimed 前后 sharedEvents 始终为空（通知尚未落 durable）', sharedEvents.length === 0)

  // claimed 同步消费后立即解锁，未 await、未 append；每工具首调 allow，下一调恢复 deny。
  emitClaimed(harness, claimedMain, currentNotice)
  checkTrue('CN3 同步 claimed 返回后立即仍无 durable event', sharedEvents.length === 0)
  r = preExecute(harness, claimedMain, 'job_output', { job_id: 'j3' })
  const claimedPostOutputFirst = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_list', {})
  const claimedPostListFirst = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'list_agents', {})
  const claimedPostAgentsFirst = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_output', { job_id: 'j3' })
  const claimedPostOutputSecond = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_list', {})
  const claimedPostListSecond = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'list_agents', {})
  const claimedPostAgentsSecond = r.kind === 'deny' && String(r.reason).includes('禁止轮询子代理状态，停止操作并等待子代理通知')
  checkTrue('CN4 实时通知后仍可重复读，job_list 保持放行，list_agents 解锁一次后仍防轮询', claimedPostOutputFirst && claimedPostListFirst && claimedPostAgentsFirst && claimedPostOutputSecond && claimedPostListSecond && claimedPostAgentsSecond)

  // 锚点变化后重复 claimed + durable：同一 message.id 仍只允许一次状态迁移。
  sharedEvents.push({ type: 'user/message', data: { id: 'claimed-user-anchor', role: 'user', source: { kind: 'user' }, content: [] } })
  r = preExecute(harness, claimedMain, 'read', {})
  const claimedAnchorReset = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_output', { job_id: 'j3' })
  const claimedAnchorWarmOutput = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_list', {})
  const claimedAnchorWarmList = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'list_agents', {})
  const claimedAnchorWarmAgents = r.kind === 'allow'
  emitClaimed(harness, claimedMain, currentNotice)
  sharedEvents.push({ type: 'user/message', data: currentNotice })
  r = preExecute(harness, claimedMain, 'job_output', { job_id: 'j3' })
  const claimedDuplicateOutput = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'job_list', {})
  const claimedDuplicateList = r.kind === 'allow'
  r = preExecute(harness, claimedMain, 'list_agents', {})
  const claimedDuplicateAgents = r.kind === 'deny' && String(r.reason).includes('禁止轮询子代理状态，停止操作并等待子代理通知')
  checkTrue('CN5 同 id 跨通道/锚点幂等，不重复清列表计数', claimedAnchorReset && claimedAnchorWarmOutput && claimedAnchorWarmList && claimedAnchorWarmAgents && claimedDuplicateOutput && claimedDuplicateList && claimedDuplicateAgents && sharedEvents.length === 2)

  // A 的后台完成通知不解除 B 的列表限制。
  const sessionEventsA = []
  const sessionEventsB = []
  const sessionA = { session: { header: { id: 'claimed-session-a', cwd: 'C:/work' }, snapshotEvents: () => sessionEventsA }, options: {}, ctx: undefined }
  const sessionB = { session: { header: { id: 'claimed-session-b', cwd: 'C:/work' }, snapshotEvents: () => sessionEventsB }, options: {}, ctx: undefined }
  for (const agent of [sessionA, sessionB]) {
    r = preExecute(harness, agent, 'job_output', { job_id: 'shared-job' })
    const outputFirst = r.kind === 'allow'
    r = preExecute(harness, agent, 'job_output', { job_id: 'shared-job' })
    const outputSecond = r.kind === 'allow'
    r = preExecute(harness, agent, 'list_agents', {})
    const listFirst = r.kind === 'allow'
    r = preExecute(harness, agent, 'list_agents', {})
    const listSecond = r.kind === 'deny'
    const seen = { outputFirst, outputSecond, listFirst, listSecond }
    const expected = { outputFirst: true, outputSecond: true, listFirst: true, listSecond: true }
    // CN7 原有计数只记录这两项的失败。
    if (!isDeepStrictEqual(seen, expected)) {
      fail += 1
      output.assertion(false, 'CN7 ' + agent.session.header.id + ' jobId/list_agents 预热边界', expected, seen)
    }
  }
  emitClaimed(harness, sessionA, noticeOf('shared-job', 'session-a-shared-job'))
  r = preExecute(harness, sessionA, 'job_output', { job_id: 'shared-job' })
  const sessionAOutputReleased = r.kind === 'allow'
  r = preExecute(harness, sessionA, 'list_agents', {})
  const sessionAListReleased = r.kind === 'allow'
  r = preExecute(harness, sessionB, 'job_output', { job_id: 'shared-job' })
  const sessionBOutputReadable = r.kind === 'allow'
  r = preExecute(harness, sessionB, 'list_agents', {})
  const sessionBListStillDenied = r.kind === 'deny'
  checkTrue('CN7 会话隔离：A 通知不解锁 B 列表', sessionAOutputReleased && sessionAListReleased && sessionBOutputReadable && sessionBListStillDenied && sessionEventsA.length === 0 && sessionEventsB.length === 0)
  emitClaimed(harness, sessionB, noticeOf('shared-job', 'session-b-shared-job'))
  r = preExecute(harness, sessionB, 'job_output', { job_id: 'shared-job' })
  const sessionBOutputReleased = r.kind === 'allow'
  r = preExecute(harness, sessionB, 'list_agents', {})
  const sessionBListReleased = r.kind === 'allow'
  checkTrue('CN8 B 收到自己的 claimed 后才解锁', sessionBOutputReleased && sessionBListReleased)

  // 坏 source/form/content/job 文本与坏 agent：均零副作用且不抛。
  const badEvents = []
  const badMain = { session: { header: { id: 'claimed-bad-input', cwd: 'C:/work' }, snapshotEvents: () => badEvents }, options: {}, ctx: undefined }
  r = preExecute(harness, badMain, 'job_output', { job_id: 'bad-job' })
  const badWarmOutput = r.kind === 'allow'
  r = preExecute(harness, badMain, 'job_output', { job_id: 'bad-job' })
  const badWarmOutputReadable = r.kind === 'allow'
  r = preExecute(harness, badMain, 'job_list', {})
  const badWarmList = r.kind === 'allow'
  r = preExecute(harness, badMain, 'job_list', {})
  const badWarmListDeny = r.kind === 'allow'
  r = preExecute(harness, badMain, 'list_agents', {})
  const badWarmAgents = r.kind === 'allow'
  r = preExecute(harness, badMain, 'list_agents', {})
  const badWarmAgentsDeny = r.kind === 'deny'
  const validContent = noticeOf('bad-job', 'valid-bad-notice').content
  const invalidMessages = [
    null,
    { id: 'bad-source-kind', role: 'user', source: { kind: 'other', form: 'notice' }, content: validContent },
    { id: 'bad-source-form', role: 'user', source: { kind: 'tool-jobs', form: 'summary' }, content: validContent },
    { id: 'bad-empty-content', role: 'user', source: { kind: 'tool-jobs', form: 'notice' }, content: [] },
    { id: 'bad-image-content', role: 'user', source: { kind: 'tool-jobs', form: 'notice' }, content: [{ type: 'image' }] },
    { id: 'bad-text-content', role: 'user', source: { kind: 'tool-jobs', form: 'notice' }, content: [{ type: 'text', text: 'not a completion notice' }] },
    { id: 'bad-content-shape', role: 'user', source: { kind: 'tool-jobs', form: 'notice' }, content: { text: 'background job bad-job' } },
    { role: 'user', source: { kind: 'tool-jobs', form: 'notice' }, content: validContent },
    { id: '', role: 'user', source: { kind: 'tool-jobs', form: 'notice' }, content: validContent },
    { id: '   ', role: 'user', source: { kind: 'tool-jobs', form: 'notice' }, content: validContent },
  ]
  let invalidThrew = false
  for (const message of invalidMessages) {
    try { emitClaimed(harness, badMain, message) } catch (error) { invalidThrew = true }
  }
  for (const agent of [undefined, null, {}, { session: { header: {} } }, { session: { header: { id: '' } } }]) {
    try { emitClaimed(harness, agent, noticeOf('bad-job', 'bad-agent-notice')) } catch (error) { invalidThrew = true }
  }
  r = preExecute(harness, badMain, 'job_output', { job_id: 'bad-job' })
  const badOutputReadable = r.kind === 'allow'
  r = preExecute(harness, badMain, 'job_list', {})
  const badListStillDenied = r.kind === 'allow'
  r = preExecute(harness, badMain, 'list_agents', {})
  const badAgentsStillDenied = r.kind === 'deny'
  checkTrue('CN9 坏输入不解除 list_agents 列表限制且不影响读取作业', !invalidThrew && badWarmOutput && badWarmOutputReadable && badWarmList && badWarmListDeny && badWarmAgents && badWarmAgentsDeny && badOutputReadable && badListStillDenied && badAgentsStillDenied && badEvents.length === 0)

  // run_code 组内整体 deny 不得预写成员计数；随后三者直接首调仍 allow。
  const groupEvents = []
  const groupMain = { session: { header: { id: 'claimed-group-preflight', cwd: 'C:/work' }, snapshotEvents: () => groupEvents }, options: {}, ctx: undefined }
  const groupCode = { code: "try { await tools['mcp__chrome-devtools-mcp__list_pages']({}) } catch (e) {}\nawait tools.job_output({ job_id: 'group-job' })\nawait tools.job_list({})\nawait tools.list_agents({})\nawait tools.write({ file_path: 'blocked.txt', content: 'x' })", description: 'MCP+claimed 组拒零计数' }
  let groupNextCalls = 0
  r = preExecute(harness, groupMain, 'run_code', groupCode, undefined, () => { groupNextCalls += 1 })
  const groupDenied = r.kind === 'deny'
  const groupOutputAfter = preExecute(harness, groupMain, 'job_output', { job_id: 'group-job' })
  const groupListAfter = preExecute(harness, groupMain, 'job_list', {})
  const groupAgentsAfter = preExecute(harness, groupMain, 'list_agents', {})
  checkTrue('CN10 MCP独立catch+三工具+受阻write整体 deny 不污染计数：next=0且直接首调仍 allow', groupDenied && groupNextCalls === 0 && groupOutputAfter.kind === 'allow' && groupListAfter.kind === 'allow' && groupAgentsAfter.kind === 'allow' && groupEvents.length === 0)

  // P0 碰撞：同一长 session 的历史 durable notice 与新 incarnation 复用 subagent-1。
  const collisionJobId = 'subagent-1'
  const collisionOldNoticeId = 'old-notice-id'
  const collisionNewNoticeId = 'new-notice-id'
  const collisionEvents = [{ type: 'user/message', data: noticeOf(collisionJobId, collisionOldNoticeId) }]
  const collisionMain = { session: { header: { id: 'claimed-collision', cwd: 'C:/work' }, snapshotEvents: () => collisionEvents }, options: {}, ctx: undefined }
  // 先消费历史 durable notice 建立 notice-id 基线，再追加新 user 锚点；锚点扫描不得删基线。
  r = preExecute(harness, collisionMain, 'read', {})
  const collisionHistoryBaseline = r.kind === 'allow'
  collisionEvents.push({ type: 'user/message', data: { id: 'collision-user-anchor', role: 'user', source: { kind: 'user' }, content: [] } })
  r = preExecute(harness, collisionMain, 'read', {})
  const collisionAnchorAfterHistory = r.kind === 'allow'
  r = preExecute(harness, collisionMain, 'job_output', { job_id: collisionJobId })
  const collisionWarmOutput = r.kind === 'allow'
  r = preExecute(harness, collisionMain, 'job_list', {})
  const collisionWarmList = r.kind === 'allow'
  r = preExecute(harness, collisionMain, 'list_agents', {})
  const collisionWarmAgents = r.kind === 'allow'
  r = preExecute(harness, collisionMain, 'job_output', { job_id: collisionJobId })
  const collisionWarmOutputReadable = r.kind === 'allow'
  r = preExecute(harness, collisionMain, 'job_list', {})
  const collisionWarmListDeny = r.kind === 'allow'
  r = preExecute(harness, collisionMain, 'list_agents', {})
  const collisionWarmAgentsDeny = r.kind === 'deny'
  const collisionNotice = noticeOf(collisionJobId, collisionNewNoticeId)
  emitClaimed(harness, collisionMain, collisionNotice)
  const collisionOutputFirst = preExecute(harness, collisionMain, 'job_output', { job_id: collisionJobId })
  const collisionOutputSecond = preExecute(harness, collisionMain, 'job_output', { job_id: collisionJobId })
  const collisionListFirst = preExecute(harness, collisionMain, 'job_list', {})
  const collisionListSecond = preExecute(harness, collisionMain, 'job_list', {})
  const collisionAgentsFirst = preExecute(harness, collisionMain, 'list_agents', {})
  const collisionAgentsSecond = preExecute(harness, collisionMain, 'list_agents', {})
  checkTrue('CN11 旧通知与新锚点：list_agents 仍受限，作业可重复读', collisionHistoryBaseline && collisionAnchorAfterHistory && collisionWarmOutput && collisionWarmList && collisionWarmAgents && collisionWarmOutputReadable && collisionWarmListDeny && collisionWarmAgentsDeny && collisionOldNoticeId !== collisionNewNoticeId && collisionJobId === 'subagent-1')
  checkTrue('CN12 新通知解除 list_agents 列表限制，作业仍可重复读', collisionOutputFirst.kind === 'allow' && collisionOutputSecond.kind === 'allow' && collisionListFirst.kind === 'allow' && collisionListSecond.kind === 'allow' && collisionAgentsFirst.kind === 'allow' && collisionAgentsSecond.kind === 'deny')

  // durable-only：只追加一条合成通知，不经 claimed；先证明同会话已受列表限制。
  const durableOnlyEvents = []
  const durableOnlyMain = { session: { header: { id: 'durable-only-main', cwd: 'C:/work' }, snapshotEvents: () => durableOnlyEvents }, options: {}, ctx: undefined }
  const durableOnlyJobId = 'subagent-2'
  const durableOnlyNotice = noticeOf(durableOnlyJobId, 'durable-only-notice-id')
  const durableWarmOutput = preExecute(harness, durableOnlyMain, 'job_output', { job_id: durableOnlyJobId })
  const durableWarmList = preExecute(harness, durableOnlyMain, 'job_list', {})
  const durableWarmAgents = preExecute(harness, durableOnlyMain, 'list_agents', {})
  const durableBlocked = preExecute(harness, durableOnlyMain, 'list_agents', {})
  check('CN13 通知前列表已拒且事件为空', { kind: durableBlocked.kind, events: durableOnlyEvents.length }, { kind: 'deny', events: 0 })
  durableOnlyEvents.push({ type: 'user/message', data: durableOnlyNotice })
  const durableOnlyOutputFirst = preExecute(harness, durableOnlyMain, 'job_output', { job_id: durableOnlyJobId })
  const durableOnlyOutputSecond = preExecute(harness, durableOnlyMain, 'job_output', { job_id: durableOnlyJobId })
  const durableOnlyListFirst = preExecute(harness, durableOnlyMain, 'job_list', {})
  const durableOnlyListSecond = preExecute(harness, durableOnlyMain, 'job_list', {})
  const durableOnlyAgentsFirst = preExecute(harness, durableOnlyMain, 'list_agents', {})
  const durableOnlyAgentsSecond = preExecute(harness, durableOnlyMain, 'list_agents', {})
  checkTrue('CN13 durable-only 通知只解除列表限制', durableWarmOutput.kind === 'allow' && durableWarmList.kind === 'allow' && durableWarmAgents.kind === 'allow' && durableOnlyOutputFirst.kind === 'allow' && durableOnlyOutputSecond.kind === 'allow' && durableOnlyListFirst.kind === 'allow' && durableOnlyListSecond.kind === 'allow' && durableOnlyAgentsFirst.kind === 'allow' && durableOnlyAgentsSecond.kind === 'deny' && durableOnlyEvents.length === 1 && durableOnlyNotice.id === 'durable-only-notice-id' && durableOnlyNotice.role === 'user')
}

// ── ⑭ R100-R105：runcodeCatchGate 开关 + safe 白名单 + 容器计费 + 实例上限 ──
r = preExecute(harness, noneMain, 'run_code', { code: "await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })", description: 'UC1 同款' })
checkTrue('R100 默认（runcodeCatchGate 缺省=关）多调用无容错 → allow（默认关放行）', r.kind === 'allow')
r = preExecute(harnessCatchOn, noneMain, 'run_code', { code: "await tools.read({ file_path: 'x' })\nawait tools.read({ file_path: 'y' })", description: 'UC1 同款' })
checkTrue('R100b runcodeCatchGate:true 多调用无容错 → deny 且含「未全部独立容错」', r.kind === 'deny' && String(r.reason).includes('未全部独立容错'))
let r101Next = 0
r = preExecute(harnessCatchOn, noneMain, 'run_code', { code: "try { await tools.read({ file_path: 'x' }) } catch (error) {}\ntry { await tools.read({ file_path: 'y' }) } catch (error) {}", description: '独立保护的合成只读组' }, undefined, () => { r101Next += 1 })
check('R101 容错开启的受保护合成只读组 → allow 且 next 一次', { kind: r.kind, next: r101Next }, { kind: 'allow', next: 1 })
r = preExecute(harnessCatchOn, noneMain, 'run_code', { code: "const safe = (p) => p.catch((e) => ({ _error: String(e).slice(0, 200) }))\nawait safe(tools.read({ file_path: 'x' }).then(() => tools.read({ file_path: 'y' })))", description: 'UC19 同款' })
checkTrue('R102 runcodeCatchGate:true safe 实参 2 调用点 → deny 且含「已保护 0 个」', r.kind === 'deny' && String(r.reason).includes('已保护 0 个'))
r = preExecute(harness, budgetPlanner, 'read', { file_path: 'x' }, { rootCallId: 'r9', parent: Symbol('r101') })
checkTrue('R103 planner 子调用（语义）预算 → allow（容器计费）', r.kind === 'allow')
{
  // 上限由 DEFAULT_EXPLORE_BUDGET 派生（= 插件 Config 的 exploreBudget 默认值）；只断 kind，不匹配拒句片段。
  const dgExec = () => ({ rootCallId: 'r1', parent: Symbol('r102') })
  let r102Ok = true
  for (let i = 1; i <= DEFAULT_EXPLORE_BUDGET + 2; i += 1) {
    const rr = preExecute(harness, budgetPlanner, 'read', { file_path: 'x' }, dgExec())
    if (i <= DEFAULT_EXPLORE_BUDGET && !(rr.kind === 'allow')) r102Ok = false
    if (i > DEFAULT_EXPLORE_BUDGET && !(rr.kind === 'deny')) r102Ok = false
  }
  checkTrue('R104 单实例子调用循环至上限+2 → 上限内 allow、超上限 deny（上限由 DEFAULT_EXPLORE_BUDGET 派生）', r102Ok)
}
{
  const plannerMock = plannerAgent
  const overCapSites = DEFAULT_EXPLORE_BUDGET + 1
  const longCode = Array.from({ length: overCapSites }, (_, i) => "await tools.read({ file_path: 'x" + i + "' })").join('\n')
  r = preExecute(harness, plannerMock, 'run_code', { code: longCode, description: overCapSites + ' 行 read 调用' })
  checkTrue('R105 planner 静态调用点超过 DEFAULT_EXPLORE_BUDGET（上限+1）→ deny且保留点数及原拒因', r.kind === 'deny' && String(r.reason).includes('静态调用点 ' + overCapSites + ' 处超过单实例子调用上限 ' + DEFAULT_EXPLORE_BUDGET))
}


const rcBridgePlannerCode = 'await tools.write({})\nawait tools.subagent_probe({})'
r = preExecute(harness, plannerAgent, 'run_code', { code: rcBridgePlannerCode, description: 'R106 planner 组判定桥接' })
const rcBridgeReason = r.kind === 'deny' ? String(r.reason) : ''
checkTrue('R106 planner run_code write+subagent_probe → 聚合两项拒绝且成员顺序 write→subagent_probe', r.kind === 'deny' && rcBridgeReason.includes('工具组共 2 项（去重后），2 项触发闸门') && rcBridgeReason.includes('规划子代理只读') && rcBridgeReason.includes('仅主会话可用') && rcBridgeReason.indexOf('- write:') < rcBridgeReason.indexOf('- subagent_probe:'))
{
  const long = Array.from({ length: DEFAULT_EXPLORE_BUDGET }, () => 'await tools.read({})').join('\n')
  const order = preExecute(harnessCatchOn, budgetPlanner, 'run_code', { code: rcBridgePlannerCode + '\n' + long })
  const denyLines = String(order.reason).split('\n').slice(1)
  const budget = budgetExhaustedText + ' 预算耗尽后 run_code 仅可调用 save_plan/edit_plan_draft，其他工具均不放行'
  checkTrue('R106b 普通组保留成员、容错、点数、预算四阶段原文顺序', order.kind === 'deny' && denyLines.length === 5 && denyLines[0] === '- write: 规划子代理只读：方案经 save_plan 落盘，其余写入一律禁止' && denyLines[1].startsWith('- subagent_probe:') && denyLines[1].includes('仅主会话可用') && denyLines[2].startsWith('- run_code: run_code 内 ' + (DEFAULT_EXPLORE_BUDGET + 2) + ' 个工具调用未全部独立容错') && denyLines[3] === '- run_code: run_code 静态调用点 ' + (DEFAULT_EXPLORE_BUDGET + 2) + ' 处超过单实例子调用上限 ' + DEFAULT_EXPLORE_BUDGET + '（exploreBudget）：请拆分多个 run_code 或减少单次调用点' && denyLines[4] === '- run_code: ' + budget)
}
r = preExecute(harness, noneMain, 'run_code', { code: 'await tools.save_plan({})\nawait tools.write({})', description: 'R107 noneMain 组判定：save_plan 放行 + write 仍拒' })
const rc107Reason = r.kind === 'deny' ? String(r.reason) : ''
checkTrue('R107 noneMain run_code save_plan+write → 组内 save_plan 放行、write 仍拒 → 聚合 deny（2 项 1 项触发，不含 save_plan 行）', r.kind === 'deny' && rc107Reason.includes('工具组共 2 项（去重后），1 项触发闸门') && rc107Reason.includes(routeDenyReason('write/edit', { route: 'none' }, gateRuntime)) && rc107Reason.includes('- write:') && rc107Reason.includes('save_plan') === false)

// ── ⑭e P0-4：会话状态生命周期（通知/job 计数/rootCall 桶）──
// 口径：账本只由启动扫描维护（见 lib/usage-ledger.js）；
// disposed 断言在监听器同步返回后立即读盘（宿主 agent/disposed 是 emit/void、不等待 Promise）；
// console.warn 局部捕获（临时替换 + finally 还原）；全部临时文件在 finally 删除。
const plannerWithId = (id, events) => ({
  session: { header: { id, origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', cwd: 'C:/work', agentPreset: PLANNER_PRESET }, snapshotEvents: () => events, append: () => {} },
  options: { model: 'deepseek-v4-pro' },
  ctx: undefined,
})
const disposedListener = (listeners, agent) => {
  const entry = listeners['agent/disposed']
  if (entry === undefined || entry.length === 0) throw new Error('agent/disposed 监听器未注册')
  return entry[0]({ agent })
}
const subCall = (listeners, agent, rid, tag) => preExecute(listeners, agent, 'read', { file_path: 'x' }, { rootCallId: rid, parent: Symbol(tag) })
const captureWarnings = (fn) => {
  const original = console.warn
  const messages = []
  console.warn = (message) => { messages.push(String(message)) }
  try { fn() } finally { console.warn = original }
  return messages
}
const captureFilteredSdkWarnings = async (fn) => {
  const original = console.warn
  const messages = []
  console.warn = (...args) => {
    const message = args.map((arg) => String(arg)).join(' ')
    if (message.includes('extra-plan: filtered tools:sdk render failed')) messages.push(message)
    else original(...args)
  }
  try {
    await fn()
  } finally {
    console.warn = original
  }
  return messages
}

checkTrue('P4-0 通知行为：完成通知解除列表限制，同 message.id 幂等', (() => {
  const behaviorHarness = makeHarness({ anchoredBootstrap: false })
  const events = []
  const agent = { session: { header: { id: 'p4-cn-behavior', cwd: 'C:/work' }, snapshotEvents: () => events }, options: {}, ctx: undefined }
  const notice = (id) => ({ id, role: 'user', source: { kind: 'tool-jobs', form: 'notice' }, content: [{ type: 'text', text: 'background job p4-cn-job (subagent: test) finished [status: completed]. Read its output with job_output.' }] })
  const first = preExecute(behaviorHarness, agent, 'list_agents', {})
  const warmDeny = preExecute(behaviorHarness, agent, 'list_agents', {})
  emitClaimed(behaviorHarness, agent, notice('p4-cn-notice'))
  const released = preExecute(behaviorHarness, agent, 'list_agents', {})
  emitClaimed(behaviorHarness, agent, notice('p4-cn-notice'))
  const duplicate = preExecute(behaviorHarness, agent, 'list_agents', {})
  return first.kind === 'allow' && warmDeny.kind === 'deny' && released.kind === 'allow' && duplicate.kind === 'deny' && events.length === 0
})())

{
  const parentId = 'dispatch-notice-parent'
  const events = []
  let wakeCalls = 0
  let inboxCalls = 0
  let nextCalls = 0
  let listed = []
  const parent = {
    session: { ...makeRouteSession({ id: parentId, cwd: 'C:/work' }, events), requestHeader: () => ({ config: { provider: 'notice-provider', model: 'notice-model', reasoningEffort: 'high' } }) },
    ctx: { get: (name) => name === 'sessionQuery' ? { observeSession: () => ({ events, [Symbol.dispose]() {} }) } : undefined },
    options: {},
    wake: () => { wakeCalls += 1 },
    inbox: { send: () => { inboxCalls += 1 } },
  }
  const agents = { get: (id) => id === parentId ? parent : undefined, list: () => listed }
  const notificationHarness = makeHarness({ anchoredBootstrap: false, agents })
  const startChild = (id, parentSession = parentId) => ({ ...childAgent(id, 'extra-plan-executor', [], { parentSession }), options: { provider: 'notice-provider', model: 'notice-model', reasoningEffort: 'high' }, model: { select(selection) { this.selection = selection }, current() { return this.selection } } })
  const runStartup = async (child) => { for (const listener of notificationHarness['agent/created']) await listener({ agent: child, source: 'startup' }) }
  const originalMessage = { role: 'user', source: { kind: 'user-message' }, content: [{ type: 'text', text: 'task' }] }
  const step = () => runWaterfall(notificationHarness, 'agent/pre-step', { agent: parent }, () => { nextCalls += 1; return { kind: 'enter', messages: [originalMessage] } })
  const childIds = Array.from({ length: 128 }, (_, index) => 'notice-child-' + index)
  for (const id of childIds) await runStartup(startChild(id))
  await runStartup(startChild('notice-foreign', 'other-notice-parent'))
  const first = await step()
  const notice = first.messages[1]
  const lines = notice?.content?.[0]?.text?.split('\n') ?? []
  const expected = childIds.map((id) => '执行者(' + id + ') 提供商:notice-provider 模型:notice-model 推理等级:high')
  checkTrue('DN128 startup登记128项在同一pre-step追加单条完整通知且不靠驻留重建', first.messages.length === 2 && first.messages[0] === originalMessage && notice?.role === 'user' && notice?.source?.kind === 'plugin:dsh-extra-plan' && isDeepStrictEqual(lines, expected) && nextCalls === 1)
  events.push({ type: 'user/message', data: notice })
  const duplicate = startChild(childIds[0])
  const fallback = startChild('notice-from-list')
  await runStartup(duplicate)
  await runStartup(startChild('notice-registered'))
  listed = [duplicate, fallback, fallback, startChild('notice-foreign-list', 'other-notice-parent')]
  const mixed = await step()
  const mixedText = mixed.messages[1]?.content?.[0]?.text
  checkTrue('DN129 驻留补登记与启动重合和历史marker去重且隔离父会话', mixed.messages.length === 2 && mixedText === ['执行者(notice-registered) 提供商:notice-provider 模型:notice-model 推理等级:high', '执行者(notice-from-list) 提供商:notice-provider 模型:notice-model 推理等级:high'].join('\n') && nextCalls === 2)
  events.push({ type: 'user/message', data: mixed.messages[1] })
  const drained = await step()
  checkTrue('DN130 已注入批次不重复且不写事件、不入inbox、不唤醒', drained.messages.length === 1 && nextCalls === 3 && parent.session.snapshotEvents().length === 2 && wakeCalls === 0 && inboxCalls === 0)
}


// ── GS11-GS16：主会话闸门状态重置提醒与真人消息边界（pre-step 集成）──
// 口径：提醒只在已接纳真人消息（decision.messages 含 source.kind=user）的 pre-step 注入，
// 取上一窗口末态（真人新消息尚未进事件流）与初始态的复位差量；同轮工具调用后的 pre-step 不注入。
// 持久化模拟：通知消息由用例写回会话事件流（与宿主在步边界落盘同形）；租约夹具沿用 sessionQuery.observeSession 契约。
{
  // 宿主契约：observeSession/snapshotEvents 交回不可变快照（新数组），闸门 DTO 归一化按数组引用缓存；
  // 因此每次持久化消息后换新数组，模拟宿主在步边界落盘后重新观察。
  const gsLeaseCtx = (holder) => ({ get: (name) => name === 'sessionQuery' ? { observeSession: () => {
    holder.observed = (holder.observed ?? 0) + 1
    return { events: holder.current, [Symbol.dispose]() { holder.disposed = (holder.disposed ?? 0) + 1 } }
  } } : undefined })
  const gsMainAgent = (id, holder) => ({ session: makeRouteSession({ id, cwd: 'C:/work' }, () => holder.current), options: {}, ctx: gsLeaseCtx(holder) })
  const gsResident = { session: { header: { id: 'gs-prober', parentSession: 'gs14-main', origin: 'subagent', agentPreset: 'extra-plan-prober' } }, options: { provider: 'gs-provider', model: 'gs-model' } }
  const gsHarness = makeHarness({ anchoredBootstrap: false, agents: { list: () => [gsResident] } })
  const gsOriginal = { role: 'user', source: { kind: 'user-message' }, content: [{ type: 'text', text: 'task' }] }
  const gsHuman = { ...gsOriginal, source: { kind: 'user' } }
  const gsPlugin = { ...gsOriginal, source: { kind: 'plugin:dsh-extra-plan' } }
  let gsNextCalls = 0
  const gsStep = (agent, accepted = [gsOriginal], proposed = accepted) => runWaterfall(gsHarness, 'agent/pre-step', { agent, messages: proposed }, async () => { gsNextCalls += 1; return { kind: 'enter', messages: accepted } })

  // GS11：同轮工具调用后的 pre-step 未接纳真人新消息，不注入复位提醒。
  const gs11Holder = { current: [umE(), ...routeGateE('plan', 'gs11-1')] }
  const gs11Main = gsMainAgent('gs11-main', gs11Holder)
  const gs11Result = await gsStep(gs11Main)
  checkTrue('GS11 无真人新消息的 pre-step（工具调用后）不注入闸门状态提醒', gs11Result.messages.length === 1 && gs11Result.messages[0] === gsOriginal && gs11Result.messages.every((message) => message?.source?.kind !== 'plugin:dsh-extra-plan') && gsNextCalls === 1)

  // GS12：已接纳真人消息的 pre-step 注入复位提醒（上一窗口 route=plan → route=none），原 decision 消息顺序保留。
  const gs12Result = await gsStep(gs11Main, [gsHuman])
  const gs12Notice = gs12Result.messages[1]
  checkTrue('GS12 已接纳真人消息的 pre-step 注入复位提醒且保留原 decision.messages 顺序', gs12Result.messages.length === 2 && gs12Result.messages[0] === gsHuman && gs12Notice?.role === 'user' && gs12Notice?.source?.kind === 'plugin:dsh-extra-plan' && gs12Notice?.content?.length === 1 && gs12Notice?.content?.[0]?.type === 'text' && gs12Notice?.content?.[0]?.text === '闸门状态更新：route=none' && gsNextCalls === 2)

  // GS13：执行者子代理即使接纳真人消息也不追加闸门状态提醒。
  const gs13Holder = { current: [umE(), ...routeGateE('plan', 'gs13-1')] }
  const gs13Child = { ...childAgent('gs13-child', 'extra-plan-executor', () => gs13Holder.current), ctx: gsLeaseCtx(gs13Holder) }
  const gs13Result = await gsStep(gs13Child, [gsHuman])
  checkTrue('GS13 执行者子代理 pre-step 即使接纳真人消息也不追加闸门状态提醒', gs13Result.messages.length === 1 && gs13Result.messages[0] === gsHuman && gs13Result.messages.every((message) => message?.source?.kind !== 'plugin:dsh-extra-plan') && gsNextCalls === 3)

  // GS14：已接纳真人消息与待派发探查者共存：先追加派发通知，再追加复位提醒，原真人消息在前。
  const gs14Holder = { current: [umE(), ...routeGateE('plan', 'gs14-old')] }
  const gs14Main = gsMainAgent('gs14-main', gs14Holder)
  const gs14Result = await gsStep(gs14Main, [gsHuman])
  const dispatchNotice = gs14Result.messages[1]
  const gs14GateNotice = gs14Result.messages[2]
  checkTrue('GS14 已接纳真人消息的 pre-step 顺序为真人消息、派发通知、复位提醒', gs14Result.messages.length === 3 && gs14Result.messages[0] === gsHuman && dispatchNotice?.source?.kind === 'plugin:dsh-extra-plan' && dispatchNotice?.content?.[0]?.text === '探查者(gs-prober) 提供商:gs-provider 模型:gs-model 推理等级:默认' && gs14GateNotice?.role === 'user' && gs14GateNotice?.source?.kind === 'plugin:dsh-extra-plan' && gs14GateNotice?.content?.[0]?.text === '闸门状态更新：route=none')
  checkTrue('GS14 入口两项既有观察加通知共用一次观察，租约各释放一次', gs14Holder.observed === 3 && gs14Holder.disposed === 3)

  // GS15：上一窗口为初始态时，即使接纳真人消息也不注入。
  const gs15Holder = { current: [umE()] }
  const gs15Main = gsMainAgent('gs15-main', gs15Holder)
  const gs15Result = await gsStep(gs15Main, [gsHuman])
  checkTrue('GS15 上一窗口为初始态时不注入复位提醒', gs15Result.messages.length === 1 && gs15Result.messages[0] === gsHuman && gs15Result.messages.every((message) => message?.source?.kind !== 'plugin:dsh-extra-plan') && gsNextCalls === 5)
  checkTrue('GS15 租约每次 pre-step 观察一次并释放一次', gs15Holder.observed === 3 && gs15Holder.disposed === 3)

  // GS15b：拟议消息含真人但最终接纳批次只有插件消息时，按最终接纳为准，不注入复位提醒。
  const gs15bHolder = { current: [umE(), ...routeGateE('plan', 'gs15b-1')] }
  const gs15bResult = await gsStep(gsMainAgent('gs15b-main', gs15bHolder), [gsPlugin], [gsHuman, gsPlugin])
  checkTrue('GS15b 拟议含真人但最终接纳批次只有插件消息时不注入复位提醒', gs15bResult.messages.length === 1 && gs15bResult.messages[0] === gsPlugin && !gs15bResult.messages.some((message) => String(message?.content?.[0]?.text ?? '').startsWith('闸门状态更新：')) && gsNextCalls === 6)

  // GS16：幂等：同轮工具调用后的 pre-step 不重复注入；新窗口闸门结果不注入；下一条真人消息只按新窗口末态出一条提醒。
  const gs16Holder = { current: [umE(), ...routeGateE('plan', 'gs16-1')] }
  const gs16Main = gsMainAgent('gs16-main', gs16Holder)
  const gs16First = await gsStep(gs16Main, [gsHuman])
  const gs16FirstNotice = gs16First.messages[1]
  gs16Holder.current = gs16Holder.current.concat([{ type: 'user/message', data: gsHuman }, { type: 'user/message', data: gs16FirstNotice }])
  const gs16AfterTool = await gsStep(gs16Main, [gsOriginal])
  gs16Holder.current = gs16Holder.current.concat(routeGateE('main', 'gs16-2'))
  const gs16NewWindow = await gsStep(gs16Main, [gsOriginal])
  const gs16Second = await gsStep(gs16Main, [gsHuman])
  checkTrue('GS16 同轮工具调用后的 pre-step 不重复注入，新窗口闸门结果不注入', gs16First.messages.length === 2 && gs16FirstNotice?.content?.[0]?.text === '闸门状态更新：route=none' && gs16AfterTool.messages.length === 1 && gs16AfterTool.messages[0] === gsOriginal && gs16NewWindow.messages.length === 1 && gs16NewWindow.messages[0] === gsOriginal && gsNextCalls === 10)
  checkTrue('GS16 下一条真人消息只注入一条按新窗口末态计算的复位提醒且不累加', gs16Second.messages.length === 2 && gs16Second.messages[0] === gsHuman && gs16Second.messages[1]?.source?.kind === 'plugin:dsh-extra-plan' && gs16Second.messages[1]?.content?.[0]?.text === '闸门状态更新：route=none' && gs16Second.messages.filter((message) => message?.source?.kind === 'plugin:dsh-extra-plan').length === 1 && gsNextCalls === 10)
  checkTrue('GS16 租约观察与释放次数按 pre-step 次数计数', gs16Holder.observed === 12 && gs16Holder.disposed === 12)
}

// GS17/18：只在独立测试快照上注入租约失败和复位回放失败。
{
  const human = { role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'new request' }] }
  const sentinel = 'fixture-reset-read-failed'
  const fixture = async (id) => {
    let events = [umE(), ...routeGateE('plan', id)]
    let fault = '', observed = 0, next = 0, hits = 0, effects = 0
    let disposed = []
    const parent = {
      session: { ...makeRouteSession({ id, cwd: 'C:/work' }, () => events), requestHeader: () => ({ config: { provider: 'notice-provider', model: 'notice-model', reasoningEffort: 'high' } }) },
      ctx: { get: name => name === 'sessionQuery' ? { observeSession() {
        const n = ++observed
        if (n === 2 && fault === 'lease') throw new Error('fixture-notice-lease-unavailable')
        const current = n !== 2 || fault !== 'reset' ? events : events.map(e => e.type === 'tool/call' ? { ...e, data: { ...e.data, arguments: Object.freeze({ get gate() { hits += 1; throw new Error(sentinel) } }) } } : e)
        return { events: current, [Symbol.dispose]() { disposed.push(n) } }
      } } : undefined },
      options: {}, wake: () => { effects += 1 }, inbox: { send: () => { effects += 1 } },
    }
    const hooks = makeHarness({ anchoredBootstrap: false, agents: { get: childId => childId === id ? parent : undefined, list: () => [] } })
    const childId = id + '-child'
    const child = { ...childAgent(childId, 'extra-plan-executor', [], { parentSession: id }), options: { provider: 'notice-provider', model: 'notice-model', reasoningEffort: 'high' }, model: { select(selection) { this.selection = selection }, current() { return this.selection } } }
    const register = async () => { for (const callback of hooks['agent/created']) await callback({ agent: child, source: 'startup' }) }
    await register()
    return { register,
      persist: message => { events = events.concat({ type: 'user/message', data: message }) },
      async run(kind, admitted = human) {
        fault = kind; observed = 0; next = 0; disposed = []; hits = 0
        events = [...events]
        const before = parent.session.snapshotEvents()
        const decision = await runWaterfall(hooks, 'agent/pre-step', { agent: parent }, () => { next += 1; return { kind: 'enter', messages: [admitted] } })
        return { decision, observed, next, disposed, hits, effects, unchanged: isDeepStrictEqual(parent.session.snapshotEvents(), before) }
      },
      expected: '执行者(' + childId + ') 提供商:notice-provider 模型:notice-model 推理等级:high',
    }
  }
  const text = result => result.decision.messages.slice(1).map(message => message?.content?.[0]?.text)
  const valid = (result, released) => result.decision.kind === 'enter' && result.decision.messages[0] === human && result.next === 1 && result.observed === 3 && isDeepStrictEqual(result.disposed, released) && result.effects === 0 && result.unchanged
  const lease = await fixture('gs17-lease')
  const skipped = await lease.run('lease')
  const recovered = await lease.run('')
  checkTrue('GS17 第二次租约不可用不注入不消费，恢复无需重登且严格按序', valid(skipped, [1, 3]) && text(skipped).length === 0 && valid(recovered, [1, 2, 3]) && isDeepStrictEqual(text(recovered), [lease.expected, '闸门状态更新：route=none']))
  if (text(recovered).length === 2) { lease.persist(recovered.decision.messages[1]); await lease.register() }
  const ordinary = { ...human, source: { kind: 'user-message' } }
  const replayed = await lease.run('', ordinary)
  checkTrue('GS17 历史 marker 重登记仍不重复', text(recovered).length === 2 && replayed.decision.messages.length === 1 && replayed.decision.messages[0] === ordinary && replayed.unchanged && replayed.effects === 0)
  const broken = await fixture('gs18-reset')
  const warnings = []
  const warn = console.warn
  let failure
  try { console.warn = message => warnings.push(String(message)); failure = await broken.run('reset') } finally { console.warn = warn }
  const normal = await fixture('gs18-normal')
  const control = await normal.run('')
  checkTrue('GS18 复位回放独自抛错仍保留派发且第2租约恰释放一次', valid(failure, [1, 2, 3]) && failure.hits === 1 && warnings.length === 1 && warnings[0].includes(sentinel) && isDeepStrictEqual(text(failure), [broken.expected]) && valid(control, [1, 2, 3]) && isDeepStrictEqual(text(control), [normal.expected, '闸门状态更新：route=none']))
}

// 实际 session/event 回调：提交后同步释放，不借下一次 pre-step 刷新。
{
  const hooks = makeHarness({ anchoredBootstrap: true, creativeMode: true, ptcRuntime: null })
  const subset = hooks.includedSubsets[0]
  const watchers = new Map()
  const set = subset.set.bind(subset)
  subset.set = (agent, names) => {
    watchers.get(agent)?.updates.push({ released: watchers.get(agent).calls.released, names: [...names].sort() })
    return set(agent, names)
  }
  const sample = (id, session) => {
    const recorder = makeArmRecorder([{ name: 'read' }, { name: 'pwsh' }])
    const agent = makeArmAgent(id, recorder.tools, true)
    if (session !== undefined) agent.session = session
    const state = { agent, calls: recorder.calls, updates: [] }
    watchers.set(agent, state)
    return state
  }
  const register = async ({ agent }) => {
    await fireAgentCreatedForArm(hooks, agent)
    await runWaterfall(hooks, 'agent/pre-step', { agent }, () => ({ kind: 'enter', messages: [] }))
  }
  const subscriptions = () => hooks['session/event']?.length ?? 0
  const view = s => subset.getAll(s.agent).map(tool => tool.name).sort()
  const snapshot = s => [s.calls.released, s.updates.length, view(s)]
  const emit = (session, type = 'step/end') => hooks['session/event']?.[0]?.(session, { type, data: { turn: 1, step: 1 } })
  const commit = (session) => {
    session.append('tool/call', { name: 'read', callId: 'fixture-sync-read', arguments: {} })
    session.append('step/end', { turn: 1, step: 1 })
  }
  const expected = ['edit_plan_draft', 'extra_plan_gate', 'save_plan', 'save_probe']
  const same = (s, before) => isDeepStrictEqual(snapshot(s), before)
  const transitioned = (s, [released, sets]) => s.calls.released === released + 1 && s.updates.length === sets + 1 && isDeepStrictEqual(s.updates.at(-1), { released: released + 1, names: expected }) && isDeepStrictEqual(view(s), expected)
  const a = sample('sync-shared-id'), b = sample('sync-shared-id')
  const unregistered = makeRouteSession(a.agent.session.header)
  const eager = subscriptions()
  await register(a)
  const first = subscriptions()
  await register(b)
  const [beforeA, beforeB] = [snapshot(a), snapshot(b)]
  checkTrue('SE1 监听按 apply 惰性唯一，两个同 ID 不同对象都处于 F', eager === 0 && first === 1 && subscriptions() === 1 && a.agent.session !== b.agent.session && a.agent.session.header.id === b.agent.session.header.id && beforeA[2].length === 0 && beforeB[2].length === 0 && a.calls.restrict.length === 1 && b.calls.restrict.length === 1)
  emit(a.agent.session)
  commit(a.agent.session); commit(unregistered)
  emit(a.agent.session, 'turn/end'); emit(b.agent.session); emit(unregistered)
  checkTrue('SE2 无持久工具调用、非 step/end 或未登记 Session 均不刷新', same(a, beforeA) && same(b, beforeB))
  const events = a.agent.session.snapshotEvents()
  const returned = emit(a.agent.session)
  checkTrue('SE3 匹配 Session 同步先释放再刷新且不产生事件', returned === undefined && transitioned(a, beforeA) && same(b, beforeB) && isDeepStrictEqual(a.agent.session.snapshotEvents(), events))
  emit(a.agent.session); commit(b.agent.session); emit(b.agent.session); emit(b.agent.session)
  checkTrue('SE4 同 ID 两 Session 分别消费，重复广播各一次', transitioned(a, beforeA) && transitioned(b, beforeB))
  const old = sample('sync-replace'), fresh = sample('sync-replace', old.agent.session), gone = sample('sync-gone')
  await register(old); await register(fresh); await register(gone)
  const [oldBefore, freshBefore, goneBefore] = [snapshot(old), snapshot(fresh), snapshot(gone)]
  disposedListener(hooks, old.agent); disposedListener(hooks, gone.agent)
  commit(fresh.agent.session); emit(fresh.agent.session); commit(gone.agent.session); emit(gone.agent.session)
  checkTrue('SE5 旧 Agent 销毁不删新登记，当前 Agent 销毁后不刷新', same(old, oldBefore) && transitioned(fresh, freshBefore) && same(gone, goneBefore) && subscriptions() === 1)
}

// P4-3：两个 session 同 rootCallId 各自 cap 内 allow、cap+1 次 deny（cap = DEFAULT_EXPLORE_BUDGET；计数按 session 隔离）
{
  // 上限由 DEFAULT_EXPLORE_BUDGET 派生；拒句逐字对拍 runCodeDispatchCapText(rid, cap+1, cap)（不再匹配文案片段）。
  const pA = plannerWithId('p4-iso-A', [DESC])
  const pB = plannerWithId('p4-iso-B', [DESC])
  const isoCap = DEFAULT_EXPLORE_BUDGET
  const isoCapText = decisions.runCodeDispatchCapText('rc-iso', isoCap + 1, isoCap)
  let isoOk = true
  for (let i = 1; i <= isoCap + 1; i += 1) {
    const ra = subCall(harness, pA, 'rc-iso', 'isoA')
    const rb = subCall(harness, pB, 'rc-iso', 'isoB')
    if (i <= isoCap && !(ra.kind === 'allow' && rb.kind === 'allow')) isoOk = false
    if (i > isoCap && !(ra.kind === 'deny' && rb.kind === 'deny' && String(ra.reason) === isoCapText && String(rb.reason) === isoCapText)) isoOk = false
  }
  checkTrue('P4-3 两 session 同 rootCallId：各自上限内 allow、上限+1 次 deny 且拒句与 runCodeDispatchCapText 派生值一致（计数按 session 隔离）', isoOk)
}

// P4-4/P4-5：session B 锚点变化不清空 session A 的计数；B 自身从 0 重开
{
  const evA = [DESC]
  const evB = [DESC]
  const pA = plannerWithId('p4-anchor-A', evA)
  const pB = plannerWithId('p4-anchor-B', evB)
  // 上限由 DEFAULT_EXPLORE_BUDGET 派生；超限拒句逐字对拍 runCodeDispatchCapText(rid, cap+1, cap)。
  const anchorCap = DEFAULT_EXPLORE_BUDGET
  const anchorCapText = decisions.runCodeDispatchCapText('rc-anchor', anchorCap + 1, anchorCap)
  let aOk = true
  for (let i = 1; i <= anchorCap; i += 1) { if (subCall(harness, pA, 'rc-anchor', 'anchorA').kind !== 'allow') aOk = false }
  const a19 = subCall(harness, pA, 'rc-anchor', 'anchorA')
  let bOk = true
  for (let i = 1; i <= 5; i += 1) { if (subCall(harness, pB, 'rc-anchor', 'anchorB').kind !== 'allow') bOk = false }
  evB.push(umE())
  const bAfterAnchor = subCall(harness, pB, 'rc-anchor', 'anchorB')
  const aAfterAnchor = subCall(harness, pA, 'rc-anchor', 'anchorA')
  checkTrue('P4-4 session B 锚点变化后 A 已累计次数不变（A 下一次仍 deny 且拒句与 runCodeDispatchCapText 派生值逐字一致），B 自身首调 allow（只删当前 session 桶）',
    aOk && bOk && a19.kind === 'deny' && bAfterAnchor.kind === 'allow' && aAfterAnchor.kind === 'deny' && String(aAfterAnchor.reason) === anchorCapText)
  let bRestartOk = true
  for (let i = 1; i <= anchorCap - 1; i += 1) { if (subCall(harness, pB, 'rc-anchor', 'anchorB').kind !== 'allow') bRestartOk = false }
  const b19 = subCall(harness, pB, 'rc-anchor', 'anchorB')
  checkTrue('P4-5 锚点变化后的 session B 从 0 重新计数：上限内仍 allow、上限+1 次 deny（拒句与 runCodeDispatchCapText 派生值逐字一致）', bRestartOk && b19.kind === 'deny' && String(b19.reason) === anchorCapText)
}

// P4-6/P4-7：disposed A 后同 sessionId 新建 agent 状态从空开始；B 的计数保持
{
  const evA = [DESC]
  const evB = [DESC]
  const dA = plannerWithId('p4-disp-A', evA)
  const dB = plannerWithId('p4-disp-B', evB)
  // 上限与超限拒句同口径派生（rid=rc-disp）。
  const dispCap = DEFAULT_EXPLORE_BUDGET
  const dispCapText = decisions.runCodeDispatchCapText('rc-disp', dispCap + 1, dispCap)
  let aOk = true
  for (let i = 1; i <= dispCap; i += 1) { if (subCall(harness, dA, 'rc-disp', 'dispA').kind !== 'allow') aOk = false }
  let bOk = true
  for (let i = 1; i <= 5; i += 1) { if (subCall(harness, dB, 'rc-disp', 'dispB').kind !== 'allow') bOk = false }
  const jFirst = preExecute(harness, dA, 'job_output', { job_id: 'job-p4-disp' })
  const jSecond = preExecute(harness, dA, 'job_output', { job_id: 'job-p4-disp' })
  disposedListener(harness, dA)
  const dA2 = plannerWithId('p4-disp-A', evA)
  const jAfter = preExecute(harness, dA2, 'job_output', { job_id: 'job-p4-disp' })
  let a2Ok = true
  for (let i = 1; i <= dispCap; i += 1) { if (subCall(harness, dA2, 'rc-disp', 'dispA2').kind !== 'allow') a2Ok = false }
  const a2Deny = subCall(harness, dA2, 'rc-disp', 'dispA2')
  checkTrue('P4-6 disposed A 后同 sessionId 新建 agent：job_output 仍可重复读与 rootCall 从 0 计数（上限内 allow、上限+1 次 deny）',
    aOk && bOk && jFirst.kind === 'allow' && jSecond.kind === 'allow' && jAfter.kind === 'allow' && a2Ok && a2Deny.kind === 'deny')
  let bKeepOk = true
  for (let i = 1; i <= 13; i += 1) { if (subCall(harness, dB, 'rc-disp', 'dispB').kind !== 'allow') bKeepOk = false }
  const b19 = subCall(harness, dB, 'rc-disp', 'dispB')
  checkTrue('P4-7 disposed A 不影响 session B：B 前序计数保持后上限内仍 allow、上限+1 次 deny 且拒句与 runCodeDispatchCapText 派生值逐字一致', bKeepOk && b19.kind === 'deny' && String(b19.reason) === dispCapText)
}

// P4-22/P4-23：disposed 仍按既有条件发 pending 探查者委派告警（在删除该 session 待认领计数之前），且重复 disposed 幂等
{
  const p4PendingEvents = [umE(), ...routeGateE('main', 'pa1')]
  const p4PendingMain = { session: { header: { id: 'p4-main-pending', cwd: 'C:/work' }, snapshotEvents: () => p4PendingEvents }, options: {}, ctx: undefined }
  const grantA = preExecute(harness, p4PendingMain, 'subagent_probe', { run_in_background: true })
  const grantB = preExecute(harness, p4PendingMain, 'subagent_probe', { run_in_background: true })
  const exactProber = claimChild('p4-exact-prober', p4PendingMain.session.header.id, makeToolsServiceMock([{ name: 'read' }]).service, 'extra-plan-prober')
  await agentCreated(harness, exactProber)
  const exactAfterCreated = includedSubsetNamesOf(exactProber)
  await stepProbe(harness, exactProber)
  check('P4-22a 精确探查者 created 名字集已含 save_probe 且 pre-step 不重复', exactAfterCreated.filter((name) => name === 'save_probe'), ['save_probe'])
  const noPendingProber = claimChild('p4-exact-prober-no-pending', 'p4-parent-no-pending', makeToolsServiceMock([{ name: 'read' }]).service, 'extra-plan-prober')
  await stepProbe(harness, noPendingProber)
  check('P4-22a 精确探查者无待认领也进名字集', includedSubsetNamesOf(noPendingProber).filter((name) => name === 'save_probe'), ['save_probe'])
  const warnings = captureWarnings(() => { disposedListener(harness, p4PendingMain) })
  const pendingWarns = warnings.filter((message) => message.includes('个记录未通过计数回退路径认领'))
  checkTrue('P4-22 disposed 仍按既有条件发 pending 探查者委派告警（计数未被提前删除）：恰 1 条、含「2 个记录未通过计数回退路径认领」与「委派方会话销毁时」',
    grantA.kind === 'allow' && grantB.kind === 'allow' && pendingWarns.length === 1 && pendingWarns[0].includes('2 个记录未通过计数回退路径认领') && pendingWarns[0].includes('委派方会话销毁时'))
  const warnings2 = captureWarnings(() => { disposedListener(harness, p4PendingMain) })
  checkTrue('P4-23 重复 disposed 幂等：待认领计数清零 → 不再告警', warnings2.filter((message) => message.includes('个记录未通过计数回退路径认领')).length === 0)
}

// ── ⑮ 创造模式装配投影矩阵：2 × 2 × 2 × 2 × 5 = 80 ───────────────────────
// 使用真实 registry schema 形状的 mock；只断言模型可见 assembly，不把隐藏误报为 runtime binding 安全隔离。
// M12 独立协议期望：固定工具名不从被测 CORDIS_PRESENTATION_TOOLS 导出生成 fixture；导出相等另行断言。
const MATRIX_CORDIS_TOOLS = ['cordis_inspect']
// 两个当前支持版本的创造模式合成 catalog 均只保留创造 skill dsh-doc，
// agent-experience 是普通项，不进入隐藏集合。
const MATRIX_CREATIVE_SKILLS = ['dsh-doc']
const MATRIX_ORDINARY_SKILLS = ['matrix-ordinary-skill', 'agent-experience']
const MATRIX_SCHEMA = (name, description, parameters) => ({
  name,
  description,
  parameters,
  output: { type: 'object', additionalProperties: true },
})
const MATRIX_OBJECT = { type: 'object', additionalProperties: true }
// 宿主 read tool 的注册 schema 复刻（registry mock）：F/PTC 段不再渲染它，仅用于工具过滤/mode 判定；
// 段文本断言见下方 readOk（F 段由 hintReadOk 结构化判据把关）。
const MATRIX_READ_PARAMETERS = { type: 'object', required: ['file_path'], properties: { file_path: { type: 'string', description: 'Path to read, resolved by the filesystem backend.' }, offset: { type: 'number', description: '1-based first line to return. Defaults to 1.' }, limit: { type: 'number', description: 'Maximum number of lines to return. Defaults to 2000.' } }, additionalProperties: false }
const MATRIX_TOOL_DEFINITIONS = [
  MATRIX_SCHEMA('bash', 'Run a bash command.', MATRIX_OBJECT),
  MATRIX_SCHEMA('pwsh', 'Run a PowerShell command.', MATRIX_OBJECT),
  MATRIX_SCHEMA('edit', 'Edit a UTF-8 text file.', MATRIX_OBJECT),
  MATRIX_SCHEMA('glob', 'Find files by glob.', MATRIX_OBJECT),
  MATRIX_SCHEMA('grep', 'Search file contents.', MATRIX_OBJECT),
  MATRIX_SCHEMA('read', 'Read a UTF-8 text file and return line-numbered content.', MATRIX_READ_PARAMETERS),
  MATRIX_SCHEMA('save_probe', 'Save an evidence report.', MATRIX_OBJECT),
  MATRIX_SCHEMA('skill', 'Load a named skill.', MATRIX_OBJECT),
  MATRIX_SCHEMA('web_search', 'Search the web.', MATRIX_OBJECT),
  MATRIX_SCHEMA('write', 'Write a UTF-8 text file.', MATRIX_OBJECT),
  ...MATRIX_CORDIS_TOOLS.map((name) => MATRIX_SCHEMA(name, 'Cordis presentation schema for ' + name + '.', MATRIX_OBJECT)),
  MATRIX_SCHEMA('run_code', 'Run a program.', { type: 'object', required: ['code', 'description'], properties: { code: { type: 'string' }, description: { type: 'string' } }, additionalProperties: false }),
]
const MATRIX_NO_WRITE = MATRIX_TOOL_DEFINITIONS.filter((schema) => schema.name !== 'write' && schema.name !== 'edit')
function matrixSchemasFor(role) {
  return role === 'main' || role === 'executor' ? MATRIX_TOOL_DEFINITIONS : MATRIX_NO_WRITE
}
function matrixDirectTools(schemas, mode) {
  if (mode === 'ptc') return schemas.filter((schema) => schema.name === 'run_code')
  // native（含任何旧值回落）＝ 全部直呼工具、无 run_code
  return schemas.filter((schema) => schema.name !== 'run_code')
}
// M12 独立期望只由输入 A/C/M/phase/role 与本文件 fixture 计算，不读取 deny 记录或 assembly 结果。
const MATRIX_ANCHORED_NATIVE_TOOLS = ['bash', 'pwsh', 'read']
function matrixExpectedToolNames(role, mode, anchored, creativeMode) {
  const roleFixtureNames = matrixSchemasFor(role).map((schema) => schema.name)
  const directNames = mode === 'ptc' ? ['run_code'] : roleFixtureNames.filter((name) => name !== 'run_code')
  const visibleNames = creativeMode ? directNames : directNames.filter((name) => !MATRIX_CORDIS_TOOLS.includes(name))
  if (anchored && mode === 'ptc') return ['run_code']
  if (anchored) return visibleNames.filter((name) => MATRIX_ANCHORED_NATIVE_TOOLS.includes(name))
  return visibleNames
}
function matrixSections(mode) {
  const sections = []
  if (mode === 'ptc') sections.push({ name: 'tools:ptc-only', text: 'Only the run_code transport is directly callable.' })
  // 宿主 tool:read 直通段（非 anchored 的夹具值）：anchored PTC 行由插件借槽覆盖为
  // 变量②手写文案，断言据此要求「满足 hintReadOk 且不等于本哨兵夹具」。
  sections.push({ name: 'tool:read', text: HOST_READ_FIXTURE })
  sections.push({ name: 'tool:cordis', text: 'Cordis guidance: ' + MATRIX_CORDIS_TOOLS.join(', ') })
  // 观察面：native 轮看 request/header 的 tools（无 tools:sdk 段）；ptc 轮看 header.system 的 tools:sdk 段。
  if (mode === 'ptc') sections.push({ name: 'tools:sdk', text: 'Original SDK declarations: ' + MATRIX_CORDIS_TOOLS.join(', ') + ', read, skill, file_path, offset, limit.' })
  sections.push({ name: 'matrix-user-section', text: 'ordinary user skill and prompt section' })
  return sections
}
function matrixAgent(role, phase, serial) {
  const schemas = matrixSchemasFor(role)
  // 0.3.0 宿主取数面：registrations.getAll(agent) 与 toolSchemas/toolDefinitions 同源，均由 matrixSchemasFor(role)
  // （= MATRIX_TOOL_DEFINITIONS 及其 no-write 子集）给出；name/description/parameters 三项原样取，不另造名单。
  const events = phase === 'first' ? [] : [{ type: 'tool/call', data: {} }]
  if (role === 'planner') events.unshift(DESC)
  const header = role === 'main'
    ? { id: 'matrix-main-' + serial, cwd: 'C:/work' }
    : { id: 'matrix-' + role + '-' + serial, origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', cwd: 'C:/work', ...role === 'planner' ? { agentPreset: PLANNER_PRESET } : {} }
  return {
    session: makeRouteSession(header, events),
    options: {},
    ctx: { get: (name) => name === 'tools' ? makeToolsServiceMock(schemas).service : undefined },
  }
}
function sectionNames(assembly) {
  return Array.isArray(assembly.sections) ? assembly.sections.map((section) => section.name) : []
}
function sectionText(assembly, name) {
  const section = Array.isArray(assembly.sections) ? assembly.sections.find((item) => item.name === name) : undefined
  return section !== undefined && typeof section.text === 'string' ? section.text : ''
}
// 声明名取手写文案，不从 SDK 骨架抽取。
function matrixCatalogDecision(creativeMode) {
  const entries = [
    ...MATRIX_ORDINARY_SKILLS.map((name) => ({ name, description: name === 'agent-experience' ? 'Ordinary agent experience skill.' : 'Ordinary skill kept in every catalog.' })),
    ...(creativeMode ? MATRIX_CREATIVE_SKILLS.map((name) => ({ name, description: 'Creative Cordis skill.' })) : []),
  ]
  return { kind: 'enter', messages: [{ source: { kind: 'skill-catalog', update: false, entries }, content: [{ type: 'text', text: 'matrix skill catalog' }] }] }
}
async function matrixCatalog(listeners, agent, creativeMode) {
  const decision = matrixCatalogDecision(creativeMode)
  return await runWaterfall(listeners, 'agent/pre-step', { agent }, async () => decision)
}
// 呈现模式二值化：both 退出，矩阵按 native 轮 与 ptc 轮两组跑（用例编号不变）。
const matrixModes = ['native', 'ptc']
const matrixRoles = ['main', 'planner', 'executor', 'reviewer', 'probe']
// 五个维度各自单点定义：循环与总数断言共用同一组维度（S4：不写死 80）。
const matrixAnchoredOptions = [false, true]
const matrixCreativeOptions = [false, true]
const matrixPhases = ['first', 'later']
let matrixCases = 0
let matrixSerial = 0
// ── S1-S3：两条可见面裁剪通路的同源结构断言（静态读插件源码，单点执行、先于矩阵 80 格 deny 行为断言）──
// 改坏任一路（开关各自再调 restrict、或不再走通用 arm、或重新引入第二套存储）即红，阻断再次分叉。
function functionBodyOfSource(source, signature) {
  const start = source.indexOf(signature)
  if (start < 0) return ''
  // 取「签名行 → 下一个同级（2 空格缩进）function/ctx.on 声明」之间的文本：
  // 不按花括号配对切，避免参数表里的对象解构与字面量花括号干扰。
  const rest = source.slice(start)
  const boundary = rest.search(/\n  (?:function |ctx\.on\()/)
  return boundary < 0 ? rest : rest.slice(0, boundary)
}
{
  const indexSource = readFileSync(PLUGIN_PATH, 'utf8')
  // 唯一裁剪调用点判据（调用名是宿主适配层的 restrictTools(，不是 tools 服务直呼 restrict(）
  const restrictToolsCallSites = indexSource.match(/restrictTools\(/g) ?? []
  const countOfText = (text, needle) => text.split(needle).length - 1
  const armBody = functionBodyOfSource(indexSource, 'function armToolRestriction(')
  const bootstrapArmBody = functionBodyOfSource(indexSource, 'function armAnchoredToolRestriction(')
  const cordisArmBody = functionBodyOfSource(indexSource, 'function armCordisPresentationRestriction(')
  // 「位置约束」：restrictTools( 与 tools.restrict( 都不得出现在 armToolRestriction 之外（用整文件计数减去函数体内计数）
  const restrictToolsOutsideArm = countOfText(indexSource, 'restrictTools(') - countOfText(armBody, 'restrictTools(')
  const toolsRestrictOutsideArm = countOfText(indexSource, 'tools.restrict(') - countOfText(armBody, 'tools.restrict(')
  checkTrue('S1 index.js 的 restrictTools 调用点恰 1 处且只位于 armToolRestriction 内（无 tools.restrict 直呼外泄）',
    restrictToolsCallSites.length === 1 && armBody.includes('restrictTools(') && restrictToolsOutsideArm === 0 &&
    toolsRestrictOutsideArm === 0 && !bootstrapArmBody.includes('restrictTools(') && !cordisArmBody.includes('restrictTools('))
  checkTrue('S2 两个开关的 arm 适配函数都调用 armToolRestriction（可见面裁剪同源不分支）',
    bootstrapArmBody.includes('armToolRestriction(') && cordisArmBody.includes('armToolRestriction('))
  checkTrue('S3 裁剪存储与释放单一来源（单一 toolRestrictions WeakMap，无第二套 cordis/anchored 存储）',
    indexSource.includes('const toolRestrictions = new WeakMap()') && !indexSource.includes('cordisRestrictions') && !indexSource.includes('anchoredRestrictions'))
}
for (const anchoredBootstrap of matrixAnchoredOptions) {
  for (const creativeMode of matrixCreativeOptions) {
    for (const mode of matrixModes) {
      for (const phase of matrixPhases) {
        for (const role of matrixRoles) {
          matrixSerial += 1
          const harnessMatrix = makeHarness({ anchoredBootstrap, creativeMode })
          const agent = matrixAgent(role, phase, matrixSerial)
          const schemas = matrixSchemasFor(role)
          const rawTools = matrixDirectTools(schemas, mode)
          // 夹具 tools 服务补三件套（registrations.getAll／names／include）+ restrict：C=0 的 cordis 裁剪只由插件
          // agent 作用域 restrict({ deny }) 承担，deny 实参要能被观测；可收窄名经 names(scope).restrictable 取，
          // 与宿主同语义（restrict 之前的集合，deny 之后仍含两名）。
          const matrixDenyCalls = []
          const matrixToolsMock = makeToolsServiceMock(schemas)
          const matrixRestrictable = matrixToolsMock.restrictable
          matrixToolsMock.service.restrict = (filter) => {
            // 同一 Agent 首轮可能另有 anchored allow；此断言只核真实 deny 轨迹。
            if (Object.hasOwn(filter, 'deny')) matrixDenyCalls.push(filter)
            return () => {}
          }
          agent.ctx = { get: (name) => (name === 'tools' ? matrixToolsMock.service : undefined) }
          // 先 arm 再算期望：期望工具面只表达 restrict deny 求值后的结果，不按 creativeMode 预先剔除。
          for (const listener of Array.isArray(harnessMatrix['agent/created']) ? harnessMatrix['agent/created'] : []) await listener({ agent, source: 'matrix' })
          const assembled = await assemble(harnessMatrix, agent, rawTools, matrixSections(mode))
          const anchored = anchoredBootstrap && phase === 'first' && (role === 'main' || role === 'planner')
          const anchoredPtc = anchored && mode === 'ptc'
          // 独立期望只看输入维度和 fixture；实际 restrict deny 记录留到下方与独立名单对拍。
          const expectedNames = matrixExpectedToolNames(role, mode, anchored, creativeMode)
          const gotNames = Array.isArray(assembled.tools) ? assembled.tools.map((tool) => tool.name) : []
          const expectedSectionNames = anchoredPtc
            ? ['extra-plan-bootstrap', 'tool:read']
            : anchored
              ? ['extra-plan-bootstrap']
              : matrixSections(mode).filter((section) => section.name !== 'tool:cordis').map((section) => section.name)
          const gotSectionNames = sectionNames(assembled)
          const namesOk = gotNames.join('|') === expectedNames.join('|')
          const sectionsOk = gotSectionNames.join('|') === expectedSectionNames.join('|')
          const sdk = sectionText(assembled, 'tools:sdk')
          const sdkBindingNames = sdkBindingNamesOf(sdk)
          const sdkCordisHits = MATRIX_CORDIS_TOOLS.filter((name) => sdk.includes(name))
          const sdkPresent = !anchored && mode !== 'native'
          const sdkOk = sdkPresent
            ? creativeMode
              ? sdkCordisHits.length === MATRIX_CORDIS_TOOLS.length && sdk.includes('read')
              : sdkCordisHits.length === 0 && sdkBindingNames.includes('read') && sdk.includes('file_path') && sdk.includes('offset') && sdk.includes('limit')
            : sdk === ''
          const cordisSection = sectionText(assembled, 'tool:cordis')
          const cordisSectionHits = MATRIX_CORDIS_TOOLS.filter((name) => cordisSection.includes(name))
          const topCordisHits = gotNames.filter((name) => MATRIX_CORDIS_TOOLS.includes(name))
          const c7Expected = creativeMode && !anchored ? MATRIX_CORDIS_TOOLS.length : 0
          const cordisOk = c7Expected === MATRIX_CORDIS_TOOLS.length
            ? cordisSectionHits.length === 0 && (mode === 'ptc' ? topCordisHits.length === 0 : topCordisHits.length === MATRIX_CORDIS_TOOLS.length)
            : cordisSectionHits.length === 0 && topCordisHits.length === 0
          // deny 通路断言（投影副本不作判据）：C=0 时 restrict({ deny }) 名单恰为宿主真实单名 cordis_inspect 且可收窄名仍含该名
          // （宿主 names(scope).restrictable 为 restrict 之前集合，allow 收窄后仍可 deny）；C=1 时 deny 名单为空。
          const denyList = matrixDenyCalls.length === 1 && Array.isArray(matrixDenyCalls[0].deny) ? matrixDenyCalls[0].deny : []
          const cordisDenyOk = creativeMode
            ? matrixDenyCalls.length === 0
            : matrixDenyCalls.length === 1
              && denyList.length === MATRIX_CORDIS_TOOLS.length
              && MATRIX_CORDIS_TOOLS.every((name) => denyList.includes(name))
              && MATRIX_CORDIS_TOOLS.every((name) => matrixRestrictable.has(name))
          const matrixCase = 'M' + matrixSerial + ' A=' + (anchoredBootstrap ? '1' : '0') + ' C=' + (creativeMode ? '1' : '0') + ' M=' + mode + ' phase=' + phase + ' role=' + role
          check(matrixCase + ' cordis restrict deny', cordisDenyOk ? [] : ['deny/restrictable'], [])
          const readText = sectionText(assembled, 'tool:read')
          let readOk
          if (anchoredPtc) {
            // F/PTC 的 tool:read 由 hintReadOk 结构化判据把关（此处实例未配置 → 内置默认），
            // 且不等于宿主直通夹具、不含官方单-read SDK 骨架与 Cordis 名称。
            readOk = hintReadOk(readText)
              && readText !== HOST_READ_FIXTURE
              && readText !== '' && gotSectionNames.includes('tool:read')
              && MATRIX_CORDIS_TOOLS.every((name) => !readText.includes(name))
          } else if (anchored) {
            readOk = readText === '' && !gotSectionNames.includes('tool:read')
          } else {
            // 非 anchored（N/P/B 与全部 L）：tool:read 保持宿主直通，插件不碰。
            readOk = readText === HOST_READ_FIXTURE
          }
          const phaseOk = (isBootstrapPhase(agent) ? 'first' : 'later') === phase
          const contextsOk = !anchored || (Array.isArray(assembled.contexts) && assembled.contexts.length === 0)
          const catalog = await matrixCatalog(harnessMatrix, agent, creativeMode)
          const matrixSessionEvents = agent.session.snapshotEvents()
          const matrixOriginalEvents = phase === 'first' ? [] : [{ type: 'tool/call', data: {} }]
          if (role === 'planner') matrixOriginalEvents.unshift(DESC)
          const matrixOriginalKept = JSON.stringify(matrixSessionEvents.slice(0, matrixOriginalEvents.length)) === JSON.stringify(matrixOriginalEvents)
          const matrixAppendedEvents = matrixSessionEvents.slice(matrixOriginalEvents.length)
          const matrixPlannerModeObserved = role === 'planner'
            ? matrixAppendedEvents.length === 1
              && matrixAppendedEvents[0]?.type === 'sandbox/mode'
              && matrixAppendedEvents[0]?.data?.mode === 'read-only'
              && matrixAppendedEvents[0]?.data?.source === 'delegation'
            : true
          const sessionDiff = Object.entries({ originalSnapshot: matrixOriginalKept, plannerSandboxEvent: matrixPlannerModeObserved }).filter(([, ok]) => !ok).map(([name]) => name)
          check(matrixCase + ' session events', sessionDiff, [])
          const catalogMessage = Array.isArray(catalog.messages) ? catalog.messages.find((message) => message !== null && typeof message === 'object' && message.source !== undefined) : undefined
          const catalogEntries = catalogMessage !== undefined && catalogMessage.source !== null && typeof catalogMessage.source === 'object' && Array.isArray(catalogMessage.source.entries) ? catalogMessage.source.entries : []
          const catalogCreative = catalogEntries.filter((entry) => entry !== null && typeof entry === 'object' && MATRIX_CREATIVE_SKILLS.includes(entry.name))
          const catalogExpected = anchored ? 0 : creativeMode ? MATRIX_CREATIVE_SKILLS.length : 0
          const catalogOk = catalogCreative.length === catalogExpected && (anchored ? catalogEntries.length === 0 : MATRIX_ORDINARY_SKILLS.every((name) => catalogEntries.some((entry) => entry !== null && typeof entry === 'object' && entry.name === name)))
          const ordinarySkillToolOk = anchoredPtc || mode !== 'ptc' ? matrixSchemasFor(role).some((schema) => schema.name === 'skill') : sdk.includes('skill')
          const ptcBoundaryOk = mode !== 'ptc' || (gotNames.length === 1 && gotNames[0] === 'run_code' && !gotNames.includes('read') && (anchoredPtc ? !gotSectionNames.includes('tools:ptc-only') : gotSectionNames.includes('tools:ptc-only')) && gotSectionNames.includes('tool:read') && (anchoredPtc ? !gotSectionNames.includes('tools:sdk') : gotSectionNames.includes('tools:sdk')))
          const hpOk = !anchoredPtc || (gotSectionNames.join('|') === 'extra-plan-bootstrap|tool:read' && sdk === '' && cordisSection === '' && !gotSectionNames.includes('matrix-user-section'))
          const hnHbOk = !(anchored && mode !== 'ptc') || (gotSectionNames.join('|') === 'extra-plan-bootstrap' && gotNames.includes('read') && !gotSectionNames.includes('tool:read') && !gotSectionNames.includes('tools:ptc-only') && !gotSectionNames.includes('tools:sdk') && !gotSectionNames.includes('tool:cordis'))
          const dimensions = { namesOk, sectionsOk, phaseOk, sdkOk, cordisOk, readOk, contextsOk, catalogOk, ordinarySkillToolOk, ptcBoundaryOk, hpOk, hnHbOk }
          const missing = Object.entries(dimensions).filter(([, ok]) => !ok).map(([name]) => name)
          const diagnosis = missing.length === 0 ? [] : { dimensions: missing, actual: { names: gotNames, sections: gotSectionNames, sdkCordis: sdkCordisHits.length, topCordis: topCordisHits.length, creativeSkills: catalogCreative.length }, expected: { cordisCount: c7Expected, creativeSkills: catalogExpected } }
          check(matrixCase + ' tools/sections/phase/presentation', diagnosis, [])
          matrixCases += 1
        }
      }
    }
  }
}
// 二值化后矩阵总数 = 五维长度之积（anchoredBootstrap × creative × mode × phase × role）
const expectedMatrixCases = matrixAnchoredOptions.length * matrixCreativeOptions.length * matrixModes.length * matrixPhases.length * matrixRoles.length
check('装配矩阵案例总数（native/ptc 两轮）', matrixCases, expectedMatrixCases)
checkTrue('M12 独立Cordis协议期望恰有1项且被测导出仅作独立对拍', MATRIX_CORDIS_TOOLS.length === 1 && new Set(MATRIX_CORDIS_TOOLS).size === 1 && CORDIS_PRESENTATION_TOOLS.length === MATRIX_CORDIS_TOOLS.length && MATRIX_CORDIS_TOOLS.every((name) => CORDIS_PRESENTATION_TOOLS.includes(name)))
const projectionSource = { tools: [{ name: 'read' }, { name: MATRIX_CORDIS_TOOLS[0] }], sections: [{ name: 'tool:cordis', text: 'hidden' }, { name: 'tools:sdk', text: 'old' }] }
const projectionCopy = projectAssemblyForPresentation(projectionSource, projectionSource.tools, { sdkText: 'read:' })
checkTrue('projectAssemblyForPresentation 返回新 assembly 且不原地修改', projectionCopy !== projectionSource && projectionSource.tools.length === 2 && projectionSource.sections[0].name === 'tool:cordis' && projectionCopy.tools.length === 1 && projectionCopy.tools[0].name === 'read' && sectionText(projectionCopy, 'tool:cordis') === '' && sectionText(projectionCopy, 'tools:sdk') === 'read:')
// C=1 创造 skill 面（换通道后）：预设 skill-filesystem 行的 config.bundledSkillDir
// 按实际 DSH_PACKAGE_MANIFEST 版本检查包内创造技能；bundledSkillDir 的 watch 为 false。
// 合成投影期望独立于物理 bundledSkillDir：单名 dsh-doc 参与 C0/C1 目录投影。
const expectedCreativeSkills = MATRIX_CREATIVE_SKILLS.slice()
// 仅允许两个已声明版本的物理根期望；未列版本和缺根不判为通过。
const physicalCreativeSkillsByVersion = {
  '0.4.0-rc.2': ['dsh-doc'],
  '0.4.0-rc.1': ['dsh-doc'],
}
const hostManifestVersion = (() => {
  if (typeof DSH_PACKAGE_MANIFEST !== 'string' || !existsSync(DSH_PACKAGE_MANIFEST)) return undefined
  try {
    const manifest = JSON.parse(readFileSync(DSH_PACKAGE_MANIFEST, 'utf8'))
    return manifest !== null && typeof manifest === 'object' && typeof manifest.version === 'string' ? manifest.version : undefined
  } catch { return undefined }
})()
const expectedPhysicalCreativeSkills = physicalCreativeSkillsByVersion[hostManifestVersion]
{
  const skillFsRow = all.find((row) => row.id === 'skill-filesystem')
  const skillFsConfig = skillFsRow !== undefined && skillFsRow.config !== undefined ? skillFsRow.config : undefined
  const bundledDir = skillFsConfig === undefined ? undefined : skillFsConfig.bundledSkillDir
  checkTrue('T9-3a 预设 skill-filesystem 行 config.watch === false 且 config.bundledSkillDir 为 string', skillFsConfig !== undefined && skillFsConfig.watch === false && typeof bundledDir === 'string')
  // T9-3b：bundledSkillDir 是 cordis-loader 的 !!js 求值域（baseUrl = 声明行所在 Loader 上下文）。
  // 以宿主 dsh 包清单为锚点求值同一表达式（同一 node 解析树），断言解析出的目录真实存在且含 CREATIVE skill 子目录。
  const resolveBundledSkillDir = () => {
    if (typeof bundledDir !== 'string') return undefined
    try {
      const evaluate = new Function('baseUrl', 'return ' + bundledDir)
      const resolved = evaluate(DSH_PACKAGE_MANIFEST !== null ? DSH_PACKAGE_MANIFEST : PLUGIN_PATH)
      return typeof resolved === 'string' ? resolved : undefined
    } catch { return undefined }
  }
  const resolvedSkillDir = resolveBundledSkillDir()
  const resolvedSkillNames = typeof resolvedSkillDir === 'string' && existsSync(resolvedSkillDir) ? readdirSync(resolvedSkillDir) : []
  checkTrue('T9-3b bundledSkillDir 按实际版本 ' + String(hostManifestVersion) + ' 解析物理 skill，未知版本/缺根不伪PASS且 config.customSkillDirs === undefined',
    Array.isArray(expectedPhysicalCreativeSkills) && typeof resolvedSkillDir === 'string' && existsSync(resolvedSkillDir) && expectedPhysicalCreativeSkills.every((name) => resolvedSkillNames.includes(name) && existsSync(join(resolvedSkillDir, name, 'SKILL.md'))) && skillFsConfig.customSkillDirs === undefined)
}
// 隐藏集合（C=0 只从 catalog 去名，旧「不注册」已废）：dsh-doc 在 CREATIVE_SKILL_NAMES，普通 agent-experience 保留且 C=0 时不隐藏。
const skillCatalogFixture = (names, update = false) => ({
  kind: 'enter',
  messages: [{
    source: { kind: 'skill-catalog', update, form: 'catalog', incomplete: false, entries: MATRIX_ORDINARY_SKILLS.map((name) => ({ name, description: name === 'agent-experience' ? 'ordinary agent experience' : 'ordinary' })).concat(names.map((name) => ({ name, description: 'creative' }))) },
    content: [{ type: 'text', text: 'matrix skill catalog' }],
  }],
})
const catalogNamesOf = (decision) => {
  const message = Array.isArray(decision.messages) ? decision.messages.find((item) => item !== null && typeof item === 'object' && item.source !== undefined && Array.isArray(item.source.entries)) : undefined
  return message === undefined ? [] : message.source.entries.map((entry) => entry.name)
}
const foreignCatalogDecision = { kind: 'enter', messages: [{ source: { kind: 'other-source', entries: [{ name: 'dsh-upgrade-plugin', description: 'keep' }] }, content: [{ type: 'text', text: 'foreign source text' }] }] }
const foreignProjected = projectSkillCatalogDecision(foreignCatalogDecision)
checkTrue('T9-3c0 非 skill-catalog source 即使带 entries 也保持对象与正文原样', foreignProjected === foreignCatalogDecision && foreignProjected.messages[0].content[0].text === 'foreign source text')
// dsh-doc 与 agent-experience 只作为当前合成投影数据；删除边界不涵盖共享投影算法。
const emptyUpdateDecision = { kind: 'enter', messages: [{ source: { kind: 'skill-catalog', update: true, form: 'catalog', incomplete: false, revision: 'empty-update', entries: [] }, content: [{ type: 'text', text: 'empty update original' }] }] }
const emptyUpdateProjected = projectSkillCatalogDecision(emptyUpdateDecision)
checkTrue('T9-3c1 空 update catalog 无创造项时保持输入对象/含form-incomplete元数据/正文', emptyUpdateProjected === emptyUpdateDecision && emptyUpdateDecision.messages[0].source.form === 'catalog' && emptyUpdateDecision.messages[0].source.incomplete === false && emptyUpdateDecision.messages[0].source.revision === 'empty-update' && emptyUpdateDecision.messages[0].content[0].text === 'empty update original')
const updateOrdinary = { name: 'agent-experience', description: 'ordinary agent experience' }
const updateCreative = { name: 'dsh-doc', description: 'current dsh doc' }
const updateUnrelatedPart = { type: 'image', data: 'unrelated-body' }
const updateDecision = { kind: 'enter', messages: [{ id: 'update-message', source: { kind: 'skill-catalog', update: true, form: 'catalog', incomplete: true, revision: 'update-1', metadata: 'keep', entries: [updateOrdinary, updateCreative] }, content: [{ type: 'text', text: 'stale catalog text' }, updateUnrelatedPart] }, foreignMessage] }
const updateProjected = projectSkillCatalogDecision(updateDecision)
const updateMessage = updateProjected.messages[0]
checkTrue('T9-3c2 update catalog 过滤创造项但保留普通项、source元数据/无关正文且不原地改输入', updateProjected !== updateDecision && updateMessage.source.update === true && updateMessage.source.form === 'catalog' && updateMessage.source.incomplete === true && updateMessage.source.revision === 'update-1' && updateMessage.source.metadata === 'keep' && updateMessage.source.entries.length === 1 && updateMessage.source.entries[0].name === 'agent-experience' && updateMessage.content[0].text.includes('The available skill catalog changed') && updateMessage.content[1] === updateUnrelatedPart && updateDecision.messages[0].source.entries.length === 2 && updateDecision.messages[0].content[0].text === 'stale catalog text' && updateProjected.messages[1] === foreignMessage)
{
  checkTrue('T9-3c 合成隐藏集合恰含单名 dsh-doc，且与当前集合逐名相等', expectedCreativeSkills.length === 1 && expectedCreativeSkills.every((name) => CREATIVE_SKILL_NAMES_FOR_TEST.has(name)) && CREATIVE_SKILL_NAMES_FOR_TEST.size === 1)
  const offHarness = makeHarness({ anchoredBootstrap: false, creativeMode: false })
  const hiddenOff = await offHarness['agent/pre-step'][0]({ agent: mainAgent }, async () => skillCatalogFixture(expectedCreativeSkills))
  const namesOff = catalogNamesOf(hiddenOff)
  checkTrue('T9-3d C=0 全 phase 隐藏创造 skill（dsh-doc）且保留普通 matrix/agent-experience', expectedCreativeSkills.every((name) => !namesOff.includes(name)) && MATRIX_ORDINARY_SKILLS.every((name) => namesOff.includes(name)))
  const onHarness = makeHarness({ anchoredBootstrap: false, creativeMode: true })
  const keptOn = await onHarness['agent/pre-step'][0]({ agent: mainAgent }, async () => skillCatalogFixture(expectedCreativeSkills))
  const namesOn = catalogNamesOf(keptOn)
  checkTrue('T9-3e C=1 非 HP1 窗口保留创造 skill（dsh-doc）与普通项（投影不隐藏普通 skill）', expectedCreativeSkills.every((name) => namesOn.includes(name)) && MATRIX_ORDINARY_SKILLS.every((name) => namesOn.includes(name)))
}
checkTrue('skill 工具仍属于普通模型可见工具', matrixDirectTools(MATRIX_TOOL_DEFINITIONS, 'native').some((tool) => tool.name === 'skill'))
checkTrue('F/L 判定识别数组型 tool/call 事件', !isBootstrapPhase({ session: { snapshotEvents: () => [{ type: ['assistant', 'tool/call'] }] } }))

// ── ⑮b P2-2：agent 级 SDK 文本复用（受控 renderer，计数是硬门槛） ────────
// 受控 renderer 只接收已完成 sdkSchemasForRendering 形状，故可逐字对拍输入与输出；
// F 只走 read 输入，完整 L 才交给 cache。耗时不参与通过/失败判定。
const p2ReadInput = [{ name: 'read', parameters: { type: 'object', required: ['file_path'] }, output: { type: 'object' } }]
const p2FullInput = [
  ...p2ReadInput,
  { name: 'alpha', parameters: { type: 'object', properties: { nested: { type: 'string' } } }, output: { type: 'array', items: { type: 'string' } } },
]
const p2AgentA = { session: { header: { id: 'p2-same-session' } } }
const p2AgentB = { session: { header: { id: 'p2-same-session' } } }
const p2Cache = createSdkTextCache()
const p2Calls = []
const p2Renderer = async (input) => {
  p2Calls.push(JSON.parse(JSON.stringify(input)))
  return 'SDK<' + JSON.stringify(input) + '>'
}
let baselineCount = 0
const baselineRenderer = (input) => { baselineCount += 1; return 'SDK<' + JSON.stringify(input) + '>' }
await baselineRenderer(p2FullInput)
await baselineRenderer(p2FullInput)
const fTextP2 = await p2Renderer(p2ReadInput)
const lTextP2a = await p2Cache.getOrCreate(p2AgentA, p2FullInput, 'typescript', p2Renderer)
const lTextP2b = await p2Cache.getOrCreate(p2AgentA, p2FullInput, 'typescript', p2Renderer)
const p2FullCalls = p2Calls.filter((input) => input.length === p2FullInput.length)
check('P2-1 基线两次完整 L renderer 计数', baselineCount, 2)
checkTrue('P2-2 受控 PTC F→L→L：F 输入只含 read、完整 L 调用精确 1 次',
  p2Calls.length === 2 && p2Calls[0].length === 1 && p2Calls[0][0].name === 'read' && p2FullCalls.length === 1)
checkTrue('P2-3 同 agent 同 key 命中且两次 L 文本逐字相等', lTextP2a === lTextP2b && p2FullCalls.length === 1 && fTextP2 !== lTextP2a)
const p2DifferentAgentBefore = p2Calls.length
await p2Cache.getOrCreate(p2AgentB, p2FullInput, 'typescript', p2Renderer)
checkTrue('P2-4 不同 agent（同 sessionId）不共享', p2Calls.length === p2DifferentAgentBefore + 1)
const p2NestedChanged = [{ ...p2FullInput[0] }, { ...p2FullInput[1], parameters: { type: 'object', properties: { nested: { type: 'number' } } } }]
const p2NestedBefore = p2Calls.length
await p2Cache.getOrCreate(p2AgentA, p2NestedChanged, 'typescript', p2Renderer)
checkTrue('P2-5 同名工具嵌套 parameters/output 改变重渲染', p2Calls.length === p2NestedBefore + 1)
const p2OutputChanged = [{ ...p2FullInput[0] }, { ...p2FullInput[1], output: { type: 'object', properties: { changed: { type: 'boolean' } } } }]
const p2OutputBefore = p2Calls.length
await p2Cache.getOrCreate(p2AgentA, p2OutputChanged, 'typescript', p2Renderer)
checkTrue('P2-6 同名工具 output schema 改变重渲染', p2Calls.length === p2OutputBefore + 1)
const p2LanguageBefore = p2Calls.length
await p2Cache.getOrCreate(p2AgentA, p2FullInput, 'python', p2Renderer)
checkTrue('P2-7 language 原值改变重渲染', p2Calls.length === p2LanguageBefore + 1)
let alternateRendererCalls = 0
const alternateRenderer = (input) => { alternateRendererCalls += 1; return 'ALT<' + JSON.stringify(input) + '>' }
const alternateText = await p2Cache.getOrCreate(p2AgentA, p2FullInput, 'python', alternateRenderer)
checkTrue('P2-8 renderer 函数引用改变重渲染', alternateRendererCalls === 1 && alternateText.startsWith('ALT<'))
const p2NewApplyCache = createSdkTextCache()
const newApplyBefore = p2Calls.length
await p2NewApplyCache.getOrCreate(p2AgentA, p2FullInput, 'typescript', p2Renderer)
checkTrue('P2-9 新 plugin apply/cache factory 无旧 entry', p2Calls.length === newApplyBefore + 1)
const fingerprintNestedA = sdkSchemasFingerprint([{ name: 'same', parameters: { alpha: 1, beta: { nested: true } }, output: { type: 'object' } }])
const fingerprintNestedB = sdkSchemasFingerprint([{ name: 'same', parameters: { alpha: 1, beta: { nested: false } }, output: { type: 'object' } }])
const fingerprintOutputB = sdkSchemasFingerprint([{ name: 'same', parameters: { alpha: 1, beta: { nested: true } }, output: { type: 'array' } }])
const fingerprintOrderA = sdkSchemasFingerprint([{ name: 'same', parameters: { alpha: 1, beta: 2 } }])
const fingerprintOrderB = sdkSchemasFingerprint([{ name: 'same', parameters: { beta: 2, alpha: 1 } }])
const fingerprintAbsent = sdkSchemasFingerprint([{ name: 'same' }])
const fingerprintUndefined = sdkSchemasFingerprint([{ name: 'same', output: undefined }])
const cyclicSchema = { name: 'cycle' }
cyclicSchema.parameters = cyclicSchema
const getterSchema = {}
Object.defineProperty(getterSchema, 'name', { enumerable: true, get: () => 'getter' })
checkTrue('P2-10 指纹覆盖嵌套 parameters/output、数组与对象键顺序及字段存在性',
  fingerprintNestedA !== fingerprintNestedB && fingerprintNestedA !== fingerprintOutputB && fingerprintOrderA !== fingerprintOrderB && fingerprintAbsent !== fingerprintUndefined)
checkTrue('P2-11 无法无损签名时 cache miss（循环引用/getter 不写入 entry）', sdkSchemasFingerprint([cyclicSchema]) === undefined && sdkSchemasFingerprint([getterSchema]) === undefined)
{
  const fingerprintOfValue = (value) => sdkSchemasFingerprint([{ name: 'b5-number', parameters: { value } }])
  const numbers = [0, -0, NaN, Infinity, -Infinity, Number.MIN_VALUE, Number.MAX_VALUE, -1.5, 1.5]
  const values = [...numbers, ...new Set(numbers.map((value) => Object.is(value, -0) ? '-0' : String(value)))]
  const fingerprints = values.map(fingerprintOfValue)
  checkTrue('B5-14 数值边界和同值文本的指纹均可区分且稳定',
    fingerprints.every((fingerprint, index) => typeof fingerprint === 'string' && fingerprint === fingerprintOfValue(values[index]))
    && new Set(fingerprints).size === values.length)

  class FormattedExamples extends Array {
    toJSON() { return ['formatted-option'] }
  }
  const schemasOf = (examples) => [{ name: 'b5-array', parameters: { examples } }]
  const plain = schemasOf(['normal-option'])
  const subclass = FormattedExamples.of('normal-option')
  const formatted = schemasOf(subclass)
  const plainFingerprint = sdkSchemasFingerprint(plain)
  checkTrue('B5-15 普通数组仍可签名，顶层和嵌套子类均拒签',
    typeof plainFingerprint === 'string' && plainFingerprint === sdkSchemasFingerprint(schemasOf(['normal-option']))
    && sdkSchemasFingerprint(subclass) === undefined && sdkSchemasFingerprint(formatted) === undefined)

  const cache = createSdkTextCache()
  const agent = {}
  const renderCalls = []
  const renderer = (schemas) => { renderCalls.push(schemas); return JSON.stringify(schemas) }
  const first = await cache.getOrCreate(agent, plain, 'typescript', renderer)
  const second = await cache.getOrCreate(agent, formatted, 'typescript', renderer)
  const third = await cache.getOrCreate(agent, formatted, 'typescript', renderer)
  const fourth = await cache.getOrCreate(agent, plain, 'typescript', renderer)
  checkTrue('B5-15 子类两次直渲染正确文本，不读取或覆盖普通数组缓存',
    first === JSON.stringify(plain) && second === JSON.stringify(formatted) && third === second && fourth === first
    && renderCalls.length === 3 && renderCalls[0] === plain && renderCalls[1] === formatted && renderCalls[2] === formatted)

  const foreign = schemasOf(runInNewContext('["normal-option"]'))
  const foreignCache = createSdkTextCache()
  const foreignAgent = {}
  const foreignCalls = []
  const foreignRenderer = (schemas) => { foreignCalls.push(schemas); return JSON.stringify(schemas) }
  const foreignFirst = await foreignCache.getOrCreate(foreignAgent, foreign, 'typescript', foreignRenderer)
  const foreignSecond = await foreignCache.getOrCreate(foreignAgent, foreign, 'typescript', foreignRenderer)
  checkTrue('B5-15 其他 realm 的普通数组拒签但保持原输入和渲染文本',
    sdkSchemasFingerprint(foreign) === undefined && foreignFirst === JSON.stringify(plain) && foreignSecond === foreignFirst
    && foreignCalls.length === 2 && foreignCalls.every((input) => input === foreign))
}
const p2ConcurrentAgent = { session: { header: { id: 'p2-concurrent' } } }
let concurrentResolve
let concurrentCalls = 0
const concurrentRenderer = () => {
  concurrentCalls += 1
  return new Promise((resolve) => { concurrentResolve = resolve })
}
const concurrentA = p2Cache.getOrCreate(p2ConcurrentAgent, p2FullInput, 'typescript', concurrentRenderer)
const concurrentB = p2Cache.getOrCreate(p2ConcurrentAgent, p2FullInput, 'typescript', concurrentRenderer)
checkTrue('P2-12 同 key 并发请求共享同一个 in-flight Promise', concurrentA === concurrentB)
await Promise.resolve()
concurrentResolve('concurrent-text')
await Promise.all([concurrentA, concurrentB])
checkTrue('P2-13 同 key 并发只启动一次 renderer', concurrentCalls === 1)
const p2RejectAgent = { session: { header: { id: 'p2-reject' } } }
let rejectNext = true
let rejectCalls = 0
const rejectThenRetryRenderer = () => {
  rejectCalls += 1
  if (rejectNext) { rejectNext = false; return Promise.reject(new Error('controlled reject')) }
  return 'retry-text'
}
let rejected = false
try { await p2Cache.getOrCreate(p2RejectAgent, p2FullInput, 'typescript', rejectThenRetryRenderer) } catch (error) { rejected = true }
const retryText = await p2Cache.getOrCreate(p2RejectAgent, p2FullInput, 'typescript', rejectThenRetryRenderer)
checkTrue('P2-14 renderer reject 不缓存，下一次相同 L 重试', rejected && rejectCalls === 2 && retryText === 'retry-text')
const p2DisposeAgent = { session: { header: { id: 'p2-dispose' } } }
let disposeCalls = 0
const disposeRenderer = (input) => { disposeCalls += 1; return 'dispose-text' }
await p2Cache.getOrCreate(p2DisposeAgent, p2FullInput, 'typescript', disposeRenderer)
p2Cache.dispose(p2DisposeAgent)
await p2Cache.getOrCreate(p2DisposeAgent, p2FullInput, 'typescript', disposeRenderer)
checkTrue('P2-15 dispose 后同 agent 再请求重渲染', disposeCalls === 2)
const p2StaleAgent = { session: { header: { id: 'p2-stale' } } }
let resolveOld
const oldPromise = p2Cache.getOrCreate(p2StaleAgent, p2FullInput, 'typescript', () => new Promise((resolve) => { resolveOld = resolve }))
await Promise.resolve()
const freshInput = [{ ...p2FullInput[0] }, { ...p2FullInput[1], parameters: { type: 'object', properties: { fresh: { type: 'string' } } } }]
let freshCalls = 0
const freshRenderer = () => { freshCalls += 1; return 'fresh-text' }
const freshPromise = p2Cache.getOrCreate(p2StaleAgent, freshInput, 'typescript', freshRenderer)
const freshText = await freshPromise
const freshBeforeLate = freshCalls
resolveOld('old-text')
await oldPromise
const staleConfirm = await p2Cache.getOrCreate(p2StaleAgent, freshInput, 'typescript', freshRenderer)
checkTrue('P2-16 旧 key 迟到 resolve 不覆盖新 entry', freshText === 'fresh-text' && staleConfirm === 'fresh-text' && freshBeforeLate === 1 && freshCalls === freshBeforeLate)
checkTrue('P2-17 entry 三元组按 renderer 身份比较且 dispose 可回收',
  sdkTextCacheEntryMatches({ fingerprint: 'f', language: 'typescript', renderer: p2Renderer }, 'f', 'typescript', p2Renderer)
  && !sdkTextCacheEntryMatches({ fingerprint: 'f', language: 'typescript', renderer: p2Renderer }, 'f', 'python', p2Renderer)
  && !sdkTextCacheEntryMatches({ fingerprint: 'f', language: 'typescript', renderer: p2Renderer }, 'f', 'typescript', alternateRenderer))
const routeSdkAnchor = DSH_PACKAGE_MANIFEST
{
  // 0.3.0 宿主 PTC 只有 typescript（内核语言闸只收 typescript，dsh-tool-registry-ptc 不提供 Python 导出）：
  // typescript 必须解析到函数，python 必须抛 unsupported SDK renderer language python，不再要求 python 返回函数。
  const p218bCaseName = 'P2-18b 实际SDK renderer 使用 language+installAnchor 文件锚（typescript 可解析；python 抛 unsupported）'
  try {
    const routeTsRenderer = await routeAssemblyPresentation.resolveToolsSdkRenderer('typescript', routeSdkAnchor)
    let routePyUnsupported = false
    try {
      await routeAssemblyPresentation.resolveToolsSdkRenderer('python', routeSdkAnchor)
    } catch (pythonError) {
      const pythonMessage = String((pythonError && pythonError.message) || pythonError)
      if (pythonMessage.includes('unsupported SDK renderer language python')) routePyUnsupported = true
      else output.error('P2-18b python renderer 抛错文案不符预期: ' + pythonMessage)
    }
    checkTrue(p218bCaseName, typeof routeTsRenderer === 'function' && routePyUnsupported === true)
  } catch (error) {
    checkTrue(p218bCaseName, false)
    output.error('P2-18b renderer: ' + String(error && error.message || error))
  }
}
const p2PresentationHarness = makeHarness({ anchoredBootstrap: true, creativeMode: false })
{
  try {
    const requireHost = createRequire(routeSdkAnchor)
    const { PtcToolRegistry } = await import(pathToFileURL(requireHost.resolve('@deepseek-ai/dsh-tool-registry-ptc')).href)
    const standardPair = requireHost('@deepseek-ai/dsh-sandbox').ESCALATION_SCHEMA_FIELDS.operation
    const outputSchema = { type: 'object', properties: { ok: { type: 'boolean' } } }
    const definition = (name, fields) => ({ name, description: name, parameters: { type: 'object', properties: { ...fields }, required: ['sandbox_permissions', 'justification'] }, output: { schema: outputSchema, render: () => [] }, execute: () => ({ ok: true }) })
    const definitions = [definition('canonical_tool', structuredClone(standardPair)), definition('custom_tool', { ...standardPair, justification: { type: 'string', description: 'custom' } })]
    const schemas = definitions.map(({ name, description, parameters, output }) => ({ name, description, parameters, output: output.schema }))
    const before = structuredClone(schemas)
    for (const programFormat of ['function-body', 'scoped-repl']) {
      for (const sandboxMode of [undefined, 'workspace-write']) {
        const runtime = { language: 'typescript', programFormat, sandboxMode }
        const registry = new PtcToolRegistry({ on: () => () => {}, effect: () => () => {} }, { name: 'run_code', runtime })
        for (const item of definitions) registry.register(item)
        const expected = registry.renderSdk({ agent: {} })
        const actual = await routeAssemblyPresentation.renderFilteredToolsSdk(schemas, runtime.language, routeSdkAnchor, runtime)
        const projected = routeAssemblyPresentation.sdkSchemasForRendering(schemas, runtime, routeSdkAnchor)
        const canonical = projected.find((tool) => tool.name === 'canonical_tool').parameters
        const custom = projected.find((tool) => tool.name === 'custom_tool').parameters
        checkTrue('PTC-HOST-PARITY ' + programFormat + ' / ' + (sandboxMode ?? '无 sandboxMode'),
          actual === expected && isDeepStrictEqual(schemas, before) && isDeepStrictEqual(custom, schemas[1].parameters)
          && (sandboxMode === undefined ? isDeepStrictEqual(canonical, schemas[0].parameters)
            : Object.keys(canonical.properties).length === 0 && canonical.required === undefined))
      }
    }
    const missing = join(ROUTE_FIXTURE.root, 'missing-ptc-anchor', 'package.json')
    const fallback = routeAssemblyPresentation.sdkSchemasForRendering(schemas, { sandboxMode: 'workspace-write' }, missing)
    checkTrue('PTC-HOST-PARITY 缺失锚点时不裁剪标准字段', isDeepStrictEqual(fallback, schemas))
  } catch (error) {
    checkTrue('PTC-HOST-PARITY 官方安装锚点或渲染调用失败', false)
    output.error('PTC-HOST-PARITY: ' + String(error?.stack ?? error))
  }
}
const p2FTrapHarness = makeHarness({ anchoredBootstrap: true, creativeMode: false, language: '__p2-unsupported-renderer-sentinel__' })
// P2-19 第二条的两个真条件各有独立证据：①captureFilteredSdkWarnings 在渲染期间换装 console.warn 并收集警告，
// 列表为空即「未走完整 SDK renderer 的告警路径」；②调用结束后 console.warn 必须仍等于调用前基线引用（已恢复）。
const p2WarnBaseline = console.warn
let p2FNative
let p2FPtc
const p2RendererWarnings = await captureFilteredSdkWarnings(async () => {
  const p2FNativeAgent = matrixAgent('main', 'first', 1001)
  const p2FPtcAgent = matrixAgent('main', 'first', 1002)
  p2FNative = await assemble(p2FTrapHarness, p2FNativeAgent, matrixDirectTools(matrixSchemasFor('main'), 'native'), matrixSections('native'))
  p2FPtc = await assemble(p2FTrapHarness, p2FPtcAgent, matrixDirectTools(matrixSchemasFor('main'), 'ptc'), matrixSections('ptc'))
})
checkTrue('P2-19 F/native 与 F/ptc 模型可见面不含完整 tools:sdk',
  !sectionNames(p2FNative).includes('tools:sdk') && !sectionNames(p2FPtc).includes('tools:sdk')
  && sectionNames(p2FNative).join('|') === 'extra-plan-bootstrap'
  && sectionNames(p2FPtc).join('|') === 'extra-plan-bootstrap|tool:read')
checkTrue('P2-19 F/native 与 F/ptc 不进入完整 SDK renderer（sentinel 语言下渲染期零警告，且 console.warn 已恢复为调用前基线）',
  p2RendererWarnings.length === 0 && console.warn === p2WarnBaseline)
const p2LLaterAgent = matrixAgent('main', 'later', 1003)
const p2LLater = await assemble(p2PresentationHarness, p2LLaterAgent, matrixDirectTools(matrixSchemasFor('main'), 'native'), matrixSections('native'))
const p2LPtcAgent = matrixAgent('main', 'later', 1004)
const p2LPtc = await assemble(p2PresentationHarness, p2LPtcAgent, matrixDirectTools(matrixSchemasFor('main'), 'ptc'), matrixSections('ptc'))
checkTrue('P2-20 native 轮 C=0 L 对拍：Cordis 隐藏、无 tools:sdk 段、目录不塌缩',
  !p2LLater.tools.some((tool) => MATRIX_CORDIS_TOOLS.includes(tool.name))
  && !sectionNames(p2LLater).includes('tool:cordis')
  && !sectionNames(p2LLater).includes('tools:sdk')
  && p2LLater.tools.length > 1)
checkTrue('P2-20 ptc 轮 C=0 L 对拍：Cordis 隐藏、tools:sdk 保留 read/file_path（观察面=header.system 的 tools:sdk 段）',
  !p2LPtc.tools.some((tool) => MATRIX_CORDIS_TOOLS.includes(tool.name))
  && !sectionNames(p2LPtc).includes('tool:cordis')
  && sectionText(p2LPtc, 'tools:sdk').includes('read')
  && sectionText(p2LPtc, 'tools:sdk').includes('file_path'))
const p2RuntimeDeny = preExecute(harness, mainAgent, 'write', {})
checkTrue('P2-21 C=0 runtime deny/权限行为保持：主会话未确认 write 仍 deny', p2RuntimeDeny.kind === 'deny' && String(p2RuntimeDeny.reason).includes('路由未确认'))

// ── ⑯ B3 收敛：shell 只读文案单源 + job_output 记录单源（T2/T3） ─────────────
// ① 六格逐字矩阵：完整字符串等值比较（不用 includes），负例锁 null 边界。
const SHELL_MATRIX = [
  ['planner', 'pwsh', { command: 'New-Item x.txt' }, H3_REASONS.plannerPwshNewItem],
  ['planner', 'bash', { command: 'rm -rf x' }, H3_REASONS.plannerBashRm],
  ['probe', 'pwsh', { command: 'Set-Content a.txt x' }, H3_REASONS.probePwshSetContent],
  ['probe', 'bash', { command: 'mkdir d' }, H3_REASONS.probeBashMkdir],
  ['reviewer', 'pwsh', { command: 'Remove-Item x' }, H3_REASONS.reviewerPwshRemoveItem],
  ['reviewer', 'bash', { command: 'echo hi > f.txt' }, H3_REASONS.reviewerBashRedirect],
]
for (const [role, toolName, args, expected] of SHELL_MATRIX) {
  check('B3-1 ' + role + '×' + toolName + ' shellMutationReason 逐字等值', shellMutationReason(role, { name: toolName, arguments: args }), expected)
}
check('B3-2 planner pwsh 只读命令（Get-ChildItem）→ null', shellMutationReason('planner', { name: 'pwsh', arguments: { command: 'Get-ChildItem' } }), null)
check('B3-3 probe bash 参数位裸词（grep -rn rm src/）→ null', shellMutationReason('probe', { name: 'bash', arguments: { command: 'grep -rn rm src/' } }), null)
check('B3-4 planner write（非 shell）→ null', shellMutationReason('planner', { name: 'write', arguments: {} }), null)
check('B3-5 reviewer edit（非 shell）→ null', shellMutationReason('reviewer', { name: 'edit', arguments: {} }), null)
checkTrue('B3-6 未知角色与缺失入参 → null（无异常）',
  shellMutationReason('executor', { name: 'pwsh', arguments: { command: 'New-Item x' } }) === null
  && shellMutationReason(undefined, { name: 'pwsh', arguments: { command: 'New-Item x' } }) === null
  && shellMutationReason('planner', undefined) === null
  && shellMutationReason('planner', { name: 'pwsh' }) === null)

// shell 判定与组拒绝保持独立。
{
  checkTrue('B3-15 shellMutationReason 实际矩阵正反识别', SHELL_MATRIX.every(([role, toolName, args, expected]) => shellMutationReason(role, { name: toolName, arguments: args }) === expected) && shellMutationReason('planner', { name: 'pwsh', arguments: { command: 'Get-ChildItem' } }) === null && shellMutationReason('executor', { name: 'pwsh', arguments: { command: 'New-Item x' } }) === null)
  checkTrue('B3-16 helper 导出复用同一生产函数且角色未知安全返回', typeof decisions.shellMutationReason === 'function' && shellMutationReason(undefined, undefined) === null)
  checkTrue('B3-17 组拒不影响后续独立读取作业', (() => {
    const groupAgent = plannerWithId('b3-behavior-group', [DESC])
    const groupResult = preExecute(harness, groupAgent, 'run_code', { code: "await tools.job_output({ job_id: 'b3-group' })\nawait tools.write({})", description: 'B3 behavior group reject' })
    const directResult = preExecute(harness, groupAgent, 'job_output', { job_id: 'b3-group' })
    return groupResult.kind === 'deny' && directResult.kind === 'allow'
  })())
}

// 监听器级：作业重复读取与组拒保持独立。
{
  const reEntryPlanner = plannerWithId('b3-reentry-planner', [DESC])
  const subExec = { rootCallId: 'b3-re-entry', parent: Symbol('b3-re-entry') }
  r = preExecute(harness, reEntryPlanner, 'job_output', { job_id: 'jr1' }, subExec)
  checkTrue('B3-20 planner run_code 内 job_output 子调用首次 re-entry → allow（容器计费口径不变）', r.kind === 'allow')
  r = preExecute(harness, reEntryPlanner, 'job_output', { job_id: 'jr1' }, subExec)
  checkTrue('B3-21 同一后台作业第二次 PTC re-entry 允许', r.kind === 'allow')
  const sideFxPlanner = plannerWithId('b3-group-deny-planner', [DESC])
  r = preExecute(harness, sideFxPlanner, 'run_code', { code: "await tools.job_output({ job_id: 'jg3' })\nawait tools.write({})", description: 'B3 组拒（write 成员）含 job_output 成员' })
  checkTrue('B3-22 组内含 job_output 成员的组拒 → deny（write 成员触发，文案不变）', r.kind === 'deny' && String(r.reason).includes('run_code 拆解预审未通过') && String(r.reason).includes('- write:'))
  r = preExecute(harness, sideFxPlanner, 'job_output', { job_id: 'jg3' })
  checkTrue('B3-23 组拒零副作用：该 job 直呼仍首次放行', r.kind === 'allow')
}

// ── ⑯ GW 系列：闸门词单源（资产 YAML config.gateWords）运行时贯通 ──────────
// 口径：apply 从本次 config.gateWords 建运行时词表（缺失/非法同步抛错、零副作用）；
// 注册恰好 6 个 prompt variable；helper/状态机/闸门共用同一实例；词值只作 routeLabel/purposeLabel 展示。
const GATE_VARIABLE_ORDER = ['extra_plan_route_main', 'extra_plan_route_executor', 'extra_plan_route_plan', 'extra_plan_route_disagree', 'extra_plan_purpose_refine', 'extra_plan_purpose_redo']
const GATE_FIELD_ORDER = ['routeMain', 'routeExecutor', 'routePlan', 'routeDisagree', 'purposeRefine', 'purposeRedo']
// 裸 harness（不合并 YAML 词表）：坏配置入口与独立实例用。
function rawHarness(config, listeners, variables) {
  const systemPrompt = { variable: (name, provider) => { variables.push({ name, provider }); return () => {} } }
  const ctx = {
    systemPrompt,
    get: (name) => (name === 'systemPrompt' ? systemPrompt : name === 'ptcRuntime' ? { language: 'typescript' } : undefined),
    on: (name, fn) => {
      if (listeners[name] === undefined) listeners[name] = []
      listeners[name].push(fn)
    },
    effect: (effectFn) => effectFn(),
    provide: (name, value) => { ctx[name] = value },
  }
  plugin.apply(ctx, config)
  return listeners
}
async function assembleWithVariables(listeners, agent, tools, sections, variables) {
  const entry = listeners['system-prompt/assemble']
  if (entry === undefined || entry.length === 0) throw new Error('assemble 监听器未注册')
  return await entry[0](null, { agent }, async () => ({ tools, sections, contexts: [], variables }))
}

check('GW1 合法配置 apply 恰好注册 6 个 prompt variable（名称与顺序）', harness.variables.map((item) => item.name), GATE_VARIABLE_ORDER)
check('GW2 provider 逐项返回当前 apply 的 config.gateWords 值', harness.variables.map((item) => item.provider({})), GATE_FIELD_ORDER.map((field) => assetGateWords[field]))
{
  // 坏配置：rawHarness 不合并默认词表 → 整组校验在 apply 内同步抛错，且此前零监听器/零变量副作用。
  const badListeners = {}
  const badVariables = []
  const badCases = [
    ['整组缺失', { anchoredBootstrap: false }],
    ['单键缺失', { anchoredBootstrap: false, gateWords: Object.assign({}, assetGateWords, { routePlan: undefined }) }],
    ['数组', { anchoredBootstrap: false, gateWords: [] }],
    ['重复值', { anchoredBootstrap: false, gateWords: Object.assign({}, assetGateWords, { routeExecutor: assetGateWords.routeMain }) }],
  ]
  let allThrowWithPrefix = true
  for (const [label, config] of badCases) {
    let message = null
    try { rawHarness(config, badListeners, badVariables) } catch (error) { message = error instanceof Error ? error.message : String(error) }
    if (message === null || !message.startsWith('extra-plan: config.gateWords')) {
      allThrowWithPrefix = false
      output.error('     坏配置用例未按前缀抛错: ' + label + ' -> ' + String(message))
    }
  }
  checkTrue('GW3 坏配置（缺组/缺键/数组/重复值）apply 同步抛错且错误前缀为 extra-plan: config.gateWords', allThrowWithPrefix)
  check('GW4 坏配置抛错前零监听器/零变量副作用', [Object.keys(badListeners).length, badVariables.length], [0, 0])
}

// 定制六词：与出厂词无子串重叠（每词互不为子串，也不含出厂词片段）。
const CUSTOM_WORDS = { routeMain: '甲直行', routeExecutor: '丁执行', routePlan: '乙规划', routeDisagree: '丙否决', purposeRefine: '己完整', purposeRedo: '庚重做' }
const customHarness = makeHarness({ anchoredBootstrap: false, gateWords: CUSTOM_WORDS })
const customRuntime = createGateRuntime(CUSTOM_WORDS)
const CUSTOM_ROUTE_LABEL = { main: CUSTOM_WORDS.routeMain, executor: CUSTOM_WORDS.routeExecutor, plan: CUSTOM_WORDS.routePlan, none: CUSTOM_WORDS.routeDisagree }
// 定制词表下的结构化结果与事件对（label 取定制词，route 枚举决定推进）
const cRouteE = (route, cid) => [callE('extra_plan_gate', cid, gateJson({ gate: 'route' })), okE(cid, gateJson({ gate: 'route', route, routeLabel: CUSTOM_ROUTE_LABEL[route], purpose: null, note: '', noteLabel: '其他说明', outcome: 'answered' }))]
const cPurposeE = (purpose, cid) => [callE('extra_plan_gate', cid, gateJson({ gate: 'purpose' })), okE(cid, gateJson({ gate: 'purpose', purpose, purposeLabel: purpose === 'refine' ? CUSTOM_WORDS.purposeRefine : CUSTOM_WORDS.purposeRedo, outcome: 'answered' }))]
const cClarifyE = (cid) => [callE('extra_plan_gate', cid, gateJson({ gate: 'clarify' })), okE(cid, gateJson({ gate: 'clarify', answers: [{ id: 'q1', selected: ['方案A'] }], outcome: 'answered' }))]
const FACTORY_WORDS_PATTERN = /主会话执行|执行者执行|规划者分析|不同意|完善方案|重新规划/

check('GW5 fresh apply：第二实例 variables 只含第二份 config 的词值', customHarness.variables.map((item) => item.provider({})), GATE_FIELD_ORDER.map((field) => CUSTOM_WORDS[field]))
check('GW6 第一实例 provider 不受第二实例影响（无跨 apply 缓存）', harness.variables.map((item) => item.provider({})).join('|'), GATE_FIELD_ORDER.map((field) => assetGateWords[field]).join('|'))

// 直呼路径（tool/call + tool/result）：定制词 label 与 route 枚举全链 main / plan+refine / executor。
const cMainRoute = mainWithEvents([umE(), ...cRouteE('main', 'c1')])
r = preExecute(customHarness, cMainRoute, 'write', {})
checkTrue('GW7 定制词「甲直行」（route=main）直呼路由 → write 放行', r.kind === 'allow')
const cPlanRefine = mainWithEvents([umE(), ...cRouteE('plan', 'c1'), ...cPurposeE('refine', 'c2'), ...cClarifyE('c3')])
check('GW8 定制词三锚点 → deriveFlowState plan/refine/clarified', decisions.deriveFlowState(cPlanRefine.session.snapshotEvents(), customRuntime), { route: 'plan', clarified: true, purpose: 'refine' })
r = preExecute(customHarness, cPlanRefine, 'subagent_plan', { run_in_background: true })
checkTrue('GW9 定制词 plan 态 → subagent_plan 放行', r.kind === 'allow')
const cExecutor = mainWithEvents([umE(), ...cRouteE('executor', 'c1'), ...cClarifyE('c2')])
check('GW10 定制词「丁执行」（route=executor）→ deriveFlowState executor/澄清不置位（clarify 需 route=plan 且目的已定）', decisions.deriveFlowState(cExecutor.session.snapshotEvents(), customRuntime), { route: 'executor', clarified: false, purpose: 'none' })
r = preExecute(customHarness, cExecutor, 'subagent', { run_in_background: true })
checkTrue('GW11 定制词执行者态 → subagent 委派放行', r.kind === 'allow')
const cPlanOnly = mainWithEvents([umE(), ...cRouteE('plan', 'c1'), ...cClarifyE('c2')])
check('GW12 定制词「乙规划」（route=plan）→ 未走执行者路线', decisions.deriveFlowState(cPlanOnly.session.snapshotEvents(), customRuntime).route, 'plan')
const cDisagree = mainWithEvents([umE(), ...cRouteE('none', 'c1')])
check('GW13 定制词「丙否决」→ route 回 none', decisions.deriveFlowState(cDisagree.session.snapshotEvents(), customRuntime).route, 'none')

// 当前嵌套 dispatch 只保留 PTC 事件链。
for (const generation of [['ptc', 'tool/ptc-dispatch-start', 'tool/ptc-dispatch']]) {
  const label = generation[0]
  const startE = (sid, argsObj) => ({ type: generation[1], data: { rootCallId: 'r1', parentCallId: 'pc1', subCallId: sid, name: 'extra_plan_gate', arguments: argsObj } })
  const endE = (sid, value) => ({ type: generation[2], data: { rootCallId: 'r1', parentCallId: 'pc1', subCallId: sid, name: 'extra_plan_gate', arguments: {}, isError: false, content: [{ type: 'text', text: gateJson(value) }] } })
  const fullEvents = [
    umE(),
    startE('n1', { gate: 'route' }), endE('n1', { gate: 'route', route: 'plan', routeLabel: CUSTOM_WORDS.routePlan, purpose: null, note: '', noteLabel: '其他说明', outcome: 'answered' }),
    startE('n2', { gate: 'purpose' }), endE('n2', { gate: 'purpose', purpose: 'redo', purposeLabel: CUSTOM_WORDS.purposeRedo, outcome: 'answered' }),
    startE('n3', { gate: 'clarify' }), endE('n3', { gate: 'clarify', answers: [{ id: 'q1', selected: ['方案A'] }], outcome: 'answered' }),
    startE('n4', { gate: 'route' }), endE('n4', { gate: 'route', route: 'plan', routeLabel: CUSTOM_WORDS.routePlan, purpose: null, note: '', noteLabel: '其他说明', outcome: 'answered' }),
  ]
  const state = decisions.deriveFlowState(fullEvents, customRuntime)
  checkTrue('GW14 ' + label + ' dispatch 定制词全链 → 重选路线复位为 plan/未澄清/目的未定', state.route === 'plan' && state.purpose === 'none' && state.clarified === false)
  r = preExecute(customHarness, mainWithEvents(fullEvents), 'subagent', { run_in_background: true })
  checkTrue('GW15 ' + label + ' dispatch 重选 plan 路线后 → subagent deny 且文案只含当前定制执行者词', r.kind === 'deny' && String(r.reason).includes(CUSTOM_WORDS.routeExecutor) && !FACTORY_WORDS_PATTERN.test(String(r.reason)))
  const approveEvents = [
    umE(),
    startE('n1', { gate: 'route' }), endE('n1', { gate: 'route', route: 'executor', routeLabel: CUSTOM_WORDS.routeExecutor, purpose: null, note: '', noteLabel: '其他说明', outcome: 'answered' }),
    startE('n2', { gate: 'purpose' }), endE('n2', { gate: 'purpose', purpose: 'refine', purposeLabel: CUSTOM_WORDS.purposeRefine, outcome: 'answered' }),
    startE('n3', { gate: 'clarify' }), endE('n3', { gate: 'clarify', answers: [{ id: 'q1', selected: ['方案A'] }], outcome: 'answered' }),
  ]
  r = preExecute(customHarness, mainWithEvents(approveEvents), 'subagent', { run_in_background: true })
  checkTrue('GW16 ' + label + ' dispatch 定制词 route=executor → subagent 委派放行', r.kind === 'allow')
}

// 旧出厂词负例：定制 runtime 下路线只由 route 枚举推进，出厂词出现在 label 上也不改变状态，deny 文案只含当前定制词。
// 防御性回归：模型手写 label／自加 (Recommended) 后缀的攻击面由专用 extra_plan_gate 收口
// （见 pe-test/docs/ai-历史故障与机制归档.md 的「旧实现与已退役路径」第 6 条）；
// GW17-GW19 保留用于锁死「状态机只认 route 枚举、不认 routeLabel 文本」这一实现不变量。
const oldWordValue = { gate: 'route', route: 'none', routeLabel: '直接执行', purpose: null, note: '', noteLabel: '其他说明', outcome: 'answered' }
const oldWordEvents = [umE(), callE('extra_plan_gate', 'o1', gateJson({ gate: 'route' })), okE('o1', gateJson(oldWordValue))]
check('GW17 定制 runtime 下提交旧出厂词 label（route=none）→ route/purpose 全部未确认', decisions.deriveFlowState(oldWordEvents, customRuntime), { route: 'none', clarified: false, purpose: 'none' })
const oldWordMain = mainWithEvents(oldWordEvents)
r = preExecute(customHarness, oldWordMain, 'write', {})
checkTrue('GW18 旧词不推进路线 → write deny 且文案含当前定制四词、不含任何出厂词', r.kind === 'deny' && String(r.reason).includes(customRuntime.options.route) && !FACTORY_WORDS_PATTERN.test(String(r.reason)))
r = preExecute(customHarness, oldWordMain, 'subagent', { run_in_background: true })
checkTrue('GW19 旧词不推进路线 → subagent deny 且文案只含当前定制执行者词', r.kind === 'deny' && String(r.reason).includes(CUSTOM_WORDS.routeExecutor) && !FACTORY_WORDS_PATTERN.test(String(r.reason)))
{
  // 状态推进分三类：answered 按枚举推进、skipped/channel-error 不改动既有字段、cancelled 全部复位。
  const skippedState = decisions.deriveFlowState([umE(), ...cRouteE('main', 's1'), callE('extra_plan_gate', 's2', gateJson({ gate: 'route' })), okE('s2', gateJson({ gate: 'route', route: 'none', routeLabel: '', purpose: null, note: '', noteLabel: '其他说明', outcome: 'skipped' }))], customRuntime)
  check('GW20 outcome=skipped（用户跳过）→ 不改动既有字段（route 保持 main）', skippedState, { route: 'main', clarified: false, purpose: 'none' })
  const channelErrorState = decisions.deriveFlowState([umE(), ...cRouteE('main', 'c1'), ...channelErrorGateE('route', 'c2')], customRuntime)
  check('GW21 outcome=channel-error（通道故障）→ 不改动既有字段（route 保持 main）', channelErrorState, { route: 'main', clarified: false, purpose: 'none' })
  const labelMismatchState = decisions.deriveFlowState([umE(), callE('extra_plan_gate', 'v1', gateJson({ gate: 'route' })), okE('v1', gateJson({ gate: 'route', route: 'none', routeLabel: CUSTOM_WORDS.routeMain, purpose: null, note: '', noteLabel: '其他说明', outcome: 'answered' }))], customRuntime)
  check('GW21b label 与枚举不一致（label=甲直行、route=none）→ 状态只认枚举，route 仍 none', labelMismatchState.route, 'none')
  const cancelledState = decisions.deriveFlowState([umE(), ...cRouteE('main', 'w1'), ...cancelledGateE('route', 'w2')], customRuntime)
  check('GW22 outcome=cancelled → 清空闸门状态（route/purpose/clarified 全复位）', cancelledState, { route: 'none', clarified: false, purpose: 'none' })
}

// A/C/M/F-L 装配投影：variables 哨兵必须在普通/过滤/anchored native/PTC/later 全部保留。
{
  const sentinel = { extra_plan_route_main: 'SENTINEL-MAIN', extra_plan_route_plan: 'SENTINEL-PLAN' }
  const sentinelTools = [{ name: 'read' }, { name: 'pwsh' }, { name: 'run_code' }]
  const ptcSections = [{ name: 'tools:ptc-only', text: 'Only the run_code transport is directly callable.' }, { name: 'tools:sdk', text: 'SDK-OLD' }]
  const plain = await assembleWithVariables(harness, mainAgent, sentinelTools, [{ name: 'tools:sdk', text: 'SDK-OLD' }], sentinel)
  check('GW23 非 anchored 过滤投影保留 variables', plain.variables, sentinel)
  const anchoredPtc = await assembleWithVariables(harnessBoot, mainAgent, sentinelTools, ptcSections, sentinel)
  check('GW24 anchored 首轮 PTC 投影保留 variables', anchoredPtc.variables, sentinel)
  const anchoredNative = await assembleWithVariables(harnessBoot, mainAgent, sentinelTools, [{ name: 'matrix-user-section', text: 'x' }], sentinel)
  check('GW25 anchored 首轮 native 投影保留 variables', anchoredNative.variables, sentinel)
  const laterAgent = mainWithEvents([callE('read', 'later-1')])
  const laterAssembly = await assembleWithVariables(harnessBoot, laterAgent, sentinelTools, ptcSections, sentinel)
  check('GW26 anchored later 恢复原 persona 变量引用且保留 variables', laterAssembly.variables, sentinel)
  const plannerAssembly = await assembleWithVariables(harnessBoot, plannerAgent, sentinelTools, ptcSections, sentinel)
  check('GW27 anchored 首轮 planner PTC 投影保留 variables', plannerAssembly.variables, sentinel)
}

// ── ⑬ live-config 构造期读文件场景 ─────────────────────
// 宿主 apply 可能传入改文件前的 cfg 快照；构造期必须把文件真值建立为第一份基线。
// 五个场景覆盖显式/env 路径、apply 集成、stamp 变化和缺文件回退。
{
  const lcDir = join(ROUTE_FIXTURE.root, 'live-config')
  const lcPathContext = createPathContext({ workspaceRoot: ROUTE_FIXTURE.root, hostDataRoot: ROUTE_FIXTURE.home })
  mkdirSync(lcDir, { recursive: true })
  // 夹具 = profile patch 内的 settings 行（当前载体：captureRowSettings 按
  // id='dsh-extra-plan-settings' + config.<key> 定位），exploreBudget 取与内置默认 18
  // 不同的值，确保「读到文件」与「回退 fallback」可区分。
  const lcFixture = (anchored, creative, budget) => '- id: dsh-extra-plan-settings\n  name: dsh-extra-plan/settings\n  config:\n    anchoredBootstrap: ' + anchored + '\n    creativeMode: ' + creative + '\n    runcodeCatchGate: true\n    crossProviderPlannerModel: false\n    plannerModel: deepseek-v4-pro\n    plannerPromptSuffix: probe\n    exploreBudget: ' + budget + '\n    modelProbeTimeoutSeconds: 7\n    otherAgentModel: ""\n    reviewerUsesPlannerModel: false\n'
  const lcOffFile = join(lcDir, 'agent-off.cordis.yml')
  const lcOnFile = join(lcDir, 'agent-on.cordis.yml')
  const lcFlipFile = join(lcDir, 'agent-creative-flip.cordis.yml')
  writeFileSync(lcOffFile, lcFixture(false, false, 7), 'utf8')
  writeFileSync(lcOnFile, lcFixture(true, false, 7), 'utf8')

  // ① 显式 configPath：构造完成即可取到文件真值，不需要任何 stamp 变化
  const lcExplicit = createLiveConfig({ configPath: lcOffFile, getPathContext: () => lcPathContext, fallbackDefaults: { exploreBudget: 18, runcodeCatchGate: false, anchoredBootstrap: true } })
  check('LC1 构造期读盘（显式 configPath）：首次取值即文件值 exploreBudget=7（fallback 18 未生效）', lcExplicit.exploreBudget, 7)
  check('LC1b 构造期读盘：布尔键同样首拍取文件真值（runcodeCatchGate=true 覆盖 fallback false）', lcExplicit.runcodeCatchGate, true)

  const lcSavedConfigPath = process.env.DSH_EXTRA_PLAN_CONFIG_PATH
  try {
    // ② 路径决议 env 分支（测试隔离已清空该变量，此处临时指向夹具文件）
    process.env.DSH_EXTRA_PLAN_CONFIG_PATH = lcOffFile
    const lcByEnv = createLiveConfig({ getPathContext: () => lcPathContext, fallbackDefaults: { exploreBudget: 18 } })
    check('LC2 构造期读盘（DSH_EXTRA_PLAN_CONFIG_PATH）：首次取值即文件值 exploreBudget=7', lcByEnv.exploreBudget, 7)

    // ③ apply 集成双向对照：传入 cfg 快照与文件真值相反时，首拍装配必须听文件（判据 = 是否注入
    //    extra-plan-bootstrap 段；anchoredBootstrap 的唯一装配读点在本插件 pre-step 装配路径）。
    const lcTools = [{ name: 'read' }, { name: 'pwsh' }, { name: 'run_code' }]
    const lcSections = [{ name: 'tools:ptc-only', text: 'Only the run_code transport is directly callable.' }]
    const lcAgent = { ...mainAgent, session: { ...mainAgent.session, header: { ...mainAgent.session.header, cwd: ROUTE_FIXTURE.root } } }
    const lcOldTrueHarness = makeHarness({ anchoredBootstrap: true })
    const lcOldTrueAssembly = await assemble(lcOldTrueHarness, lcAgent, lcTools, lcSections)
    checkTrue('LC3 旧快照(true) vs 文件真值(false)：首拍装配不注入 extra-plan-bootstrap（文件真值胜出）', !lcOldTrueAssembly.sections.some((section) => section.name === 'extra-plan-bootstrap'))
    process.env.DSH_EXTRA_PLAN_CONFIG_PATH = lcOnFile
    const lcOldFalseHarness = makeHarness({ anchoredBootstrap: false })
    const lcOldFalseAssembly = await assemble(lcOldFalseHarness, lcAgent, lcTools, lcSections)
    checkTrue('LC3b 反向对照：旧快照(false) vs 文件真值(true) → 首拍装配注入 extra-plan-bootstrap（判据敏感）', lcOldFalseAssembly.sections.some((section) => section.name === 'extra-plan-bootstrap'))

    // 同一 harness/Agent 在同一 W 夹具上 C=false→true→false 热翻转。
    // 每次改写同时改变 size（7→421→7），不 sleep、不新建 Agent，不把冷启动冒充热读。
    process.env.DSH_EXTRA_PLAN_CONFIG_PATH = lcFlipFile
    writeFileSync(lcFlipFile, lcFixture(false, false, 7), 'utf8')
    const lcFlipHarness = makeHarness({ anchoredBootstrap: true, creativeMode: true })
    const lcFlipAgent = lcAgent
    const lcFlipAgentsSeen = []
    const lcFlipNext = async () => { lcFlipAgentsSeen.push(lcFlipAgent); return skillCatalogFixture(expectedCreativeSkills) }
    const lcFlipFalse = await lcFlipHarness['agent/pre-step'][0]({ agent: lcFlipAgent }, lcFlipNext)
    const lcFlipFalseNames = catalogNamesOf(lcFlipFalse)
    const lcFlipFalseSize = readFileSync(lcFlipFile, 'utf8').length
    writeFileSync(lcFlipFile, lcFixture(false, true, 421), 'utf8')
    const lcFlipTrueSize = readFileSync(lcFlipFile, 'utf8').length
    const lcFlipTrue = await lcFlipHarness['agent/pre-step'][0]({ agent: lcFlipAgent }, lcFlipNext)
    const lcFlipTrueNames = catalogNamesOf(lcFlipTrue)
    writeFileSync(lcFlipFile, lcFixture(false, false, 7), 'utf8')
    const lcFlipFalseAgainSize = readFileSync(lcFlipFile, 'utf8').length
    const lcFlipFalseAgain = await lcFlipHarness['agent/pre-step'][0]({ agent: lcFlipAgent }, lcFlipNext)
    const lcFlipFalseAgainNames = catalogNamesOf(lcFlipFalseAgain)
    checkTrue('LC3c 同一 harness/Agent C false→true→false 即时投影、size stamp变化且不新建',
      expectedCreativeSkills.every((name) => !lcFlipFalseNames.includes(name))
      && expectedCreativeSkills.every((name) => lcFlipTrueNames.includes(name))
      && expectedCreativeSkills.every((name) => !lcFlipFalseAgainNames.includes(name))
      && MATRIX_ORDINARY_SKILLS.every((name) => lcFlipFalseNames.includes(name) && lcFlipTrueNames.includes(name) && lcFlipFalseAgainNames.includes(name))
      && lcFlipFalseSize !== lcFlipTrueSize && lcFlipTrueSize !== lcFlipFalseAgainSize
      && lcFlipAgentsSeen.length === 3 && new Set(lcFlipAgentsSeen).size === 1 && lcFlipAgentsSeen[0] === lcAgent)
  } finally {
    if (lcSavedConfigPath === undefined) delete process.env.DSH_EXTRA_PLAN_CONFIG_PATH
    else process.env.DSH_EXTRA_PLAN_CONFIG_PATH = lcSavedConfigPath
  }

  // ④ 后续取值仍走 mtimeMs+size 变更检测：文件改写（size 同步变化）→ 取值跟进
  writeFileSync(lcOffFile, lcFixture(false, false, 421), 'utf8')
  check('LC4 文件改写后 stamp 变化 → 取值跟进 exploreBudget=421', lcExplicit.exploreBudget, 421)

  // ⑤ 读盘失败（文件不存在）→ 构造期回退 fallbackDefaults 且不抛（自带一次 console.warn 防抖）
  const lcMissing = createLiveConfig({ configPath: join(lcDir, 'missing.cordis.yml'), getPathContext: () => lcPathContext, fallbackDefaults: { exploreBudget: 18 } })
  check('LC5 文件不存在 → 构造期回退 fallback exploreBudget=18（不抛）', lcMissing.exploreBudget, 18)
   const liveGetterNames = ['anchoredBootstrap', 'creativeMode', 'runcodeCatchGate', 'crossProviderPlannerModel', 'plannerModel', 'plannerPromptSuffix', 'exploreBudget', 'modelProbeTimeoutSeconds', 'otherAgentModel', 'reviewerUsesPlannerModel']
   checkTrue('LC6 live-config 暴露十项热读 getter，toolPresentationMode 不作运行时 getter', liveGetterNames.length === 10 && liveGetterNames.every((key) => key in lcExplicit) && Object.keys(lcExplicit).filter((key) => key !== 'get').every((key) => liveGetterNames.includes(key)) && !('toolPresentationMode' in lcExplicit))

  rmSync(lcDir, { recursive: true, force: true })
}

// ── ⑮（DZ 段）闸门拒绝中文呈现与状态机连带修复 ────────
// 编号沿用方案步骤 7 的「⑮ 段」口径（脚本内既有 ⑮ 为创造模式装配投影矩阵段，两段各归各的）。
// 覆盖：状态机「通道故障不改动字段、取消全部复位」对照（DZ7/DZ8）、tools/post-execute 呈现改写（DZ9-DZ12）。
// 全部经 makeHarness 注册的真实监听器与真实 gateRuntime 词表；拒绝文案取闸门产物，不自造第二份。
{
  // 真实拒绝产物（route 非 main 时 write 由 mainGateReason 拒绝；none 态 write 必拒）
  const dzDeny = preExecute(harness, noneMain, 'write', {}, { sub: true, rootCallId: 'rc-1', parent: 'rc-1' })
  const dzDenyOk = dzDeny.kind === 'deny'
  const dzReason = dzDenyOk ? String(dzDeny.reason) : ''
  const dzText = 'Error: ' + dzReason
  // post-execute 宿主失败结果形状（逐字同宿主证据链：error.message 带英文包装与 worker.cjs 堆栈）
  const dzFailOf = (reason) => ({
    isError: true,
    error: { message: 'Error: code run failed (exception): ToolCallError: ' + reason + '\n    at bindingFailure (file:///D:/app/node_modules/@deepseek-ai/dsh-code-runtime/lib/worker.cjs:759:22)' },
    content: [{ type: 'text', text: 'Error: code run failed (exception): ToolCallError: ' + reason }],
  })
  const dzEntry = harness['tools/post-execute']
  const dzHook = dzEntry !== undefined && Array.isArray(dzEntry) && dzEntry.length > 0 ? dzEntry[0] : null
  const dzPass = { kind: 'accept', marker: 'passthrough' }
  const dzNext = () => dzPass

  // DZ7/DZ8：状态机对照（同一三锚点事件序，仅末次 outcome 不同：channel-error 保留既有字段 / cancelled 全部复位）
  const dzStart = (sid, argsObj) => ({ type: 'tool/ptc-dispatch-start', data: { rootCallId: 'rc-1', parentCallId: 'pc-1', subCallId: sid, name: 'extra_plan_gate', arguments: argsObj } })
  const dzEnd = (sid, text) => ({ type: 'tool/ptc-dispatch', data: { rootCallId: 'rc-1', parentCallId: 'pc-1', subCallId: sid, name: 'extra_plan_gate', arguments: {}, isError: false, content: [{ type: 'text', text }] } })
  const dzRouteReady = [umE(), ...routeGateE('plan', 'a1'), ...purposeGateE('refine', 'a2'), ...clarifyGateE('a3')]
  const dzChannelErrorEvents = dzRouteReady.concat([dzStart('n4', { gate: 'purpose' }), dzEnd('n4', gateJson(outcomeGateValue('purpose', 'channel-error')))])
  check('DZ7 通道故障（channel-error）不改动既有字段：plan/refine/clarified 三锚点原样保留', deriveFlowState(dzChannelErrorEvents, gateRuntime), { route: 'plan', clarified: true, purpose: 'refine' })
  const dzCancelEvents = dzRouteReady.concat([dzStart('n4', { gate: 'purpose' }), dzEnd('n4', gateJson(outcomeGateValue('purpose', 'cancelled')))])
  check('DZ8 取消（cancelled）清空闸门状态：route/purpose/clarified 全部复位', deriveFlowState(dzCancelEvents, gateRuntime), { route: 'none', clarified: false, purpose: 'none' })

  // DZ9：钩子命中（记录来自上面真实 deny；rootCallId rc-1）
  const dzOut9 = dzHook === null ? null : dzHook({ agent: mainAgent, name: 'run_code', callId: 'rc-1', rootCallId: 'rc-1' }, dzFailOf(dzReason), dzNext)
  checkTrue('DZ9 post-execute 命中：content 改写为「Error: <真实 deny reason>」且无英文包装/堆栈', dzDenyOk && dzHook !== null && dzOut9 !== null && JSON.stringify(dzOut9) === JSON.stringify({ kind: 'accept', content: [{ type: 'text', text: dzText }] }) && !String(dzOut9.content[0].text).includes('code run failed') && !String(dzOut9.content[0].text).includes('bindingFailure') && !String(dzOut9.content[0].text).includes('worker.cjs'))
  // DZ10：无记录 → next() 透传（原样返回 next 结果，不改写）
  const dzOut10 = dzHook === null ? null : dzHook({ agent: mainAgent, name: 'run_code', callId: 'rc-none', rootCallId: 'rc-none' }, dzFailOf('未记录的其它失败原因'), dzNext)
  checkTrue('DZ10 无记录 → next() 透传（result 不被改写）', dzOut10 === dzPass)
  // DZ11：exec.name!=='run_code' → 透传；且记录不被消费（随后同名 rootCallId 的 run_code 仍命中）
  const dz11Pre = preExecute(harness, noneMain, 'write', {}, { sub: true, rootCallId: 'rc-11', parent: 'rc-11' })
  const dz11Reason = dz11Pre.kind === 'deny' ? String(dz11Pre.reason) : ''
  const dzOut11 = dzHook === null ? null : dzHook({ agent: mainAgent, name: 'write', callId: 'rc-11', rootCallId: 'rc-11' }, dzFailOf(dz11Reason), dzNext)
  const dzHit11 = dzHook === null ? null : dzHook({ agent: mainAgent, name: 'run_code', callId: 'rc-11', rootCallId: 'rc-11' }, dzFailOf(dz11Reason), dzNext)
  checkTrue('DZ11 exec.name!==run_code → 透传（且记录未消费：同名 run_code 随后仍命中）', dzOut11 === dzPass && dzHit11 !== null && dzHit11 !== dzPass && String(dzHit11.content[0].text) === 'Error: ' + dz11Reason)
  // DZ12：消费即清——rc-1 记录已在 DZ9 被消费，第二次调用（同一 rootId）透传
  const dzOut12 = dzHook === null ? null : dzHook({ agent: mainAgent, name: 'run_code', callId: 'rc-1', rootCallId: 'rc-1' }, dzFailOf(dzReason), dzNext)
  checkTrue('DZ12 消费即清：同一 rootId 第二次调用 → 透传', dzOut12 === dzPass)
}

// ── ⑰ T9-3 契约硬门槛：isolate / volatile / 写链 / 声明行覆盖 ────────
// 四组断言全部机械可核对：isolate 名单（预设挂载必过审计）、settings 行 Config 13 字段
// 全 volatile（12 项 extra-plan + 1 项装载期宿主行）、1 项装载期宿主行写链（声明行 plugins 整体重述）、
// 声明行与生成产物一致性。
{
  // ① isolate：各组名单并集 ⊇ {subagentModelSelection, toolResultPruner, planMode} 且值全 true。
  const requiredIsolate = ['subagentModelSelection', 'toolResultPruner', 'planMode']
  const isolateGroups = all.filter((row) => row.group === true)
  const isolateEntries = isolateGroups.flatMap((row) => Object.entries(row.isolate ?? {}).map(([name, value]) => ({ group: row.id, name, value })))
  const isolateNames = new Set(isolateEntries.map(({ name }) => name))
  checkTrue('T9-3f 预设各组 isolate 名单并集 ⊇ {subagentModelSelection, toolResultPruner, planMode}', requiredIsolate.every((name) => isolateNames.has(name)))
  check('T9-3g 各组 isolate 项均严格为 true', isolateEntries.filter(({ value }) => value !== true), [])
  const delegationRow = all.find((row) => row.id === 'delegation')
  const compactionRow = all.find((row) => row.id === 'compaction')
  const planningRow = all.find((row) => row.id === 'planning')
  const extraPlanGroupRow = all.find((row) => row.id === 'extra-plan-group')
  checkTrue('T9-3h 四组带 isolate 且覆盖必要项',
    delegationRow?.isolate?.subagentModelSelection === true &&
    planningRow?.isolate?.planMode === true &&
    compactionRow?.isolate?.toolResultPruner === true &&
    extraPlanGroupRow?.isolate !== undefined && extraPlanGroupRow.isolate !== null && Object.keys(extraPlanGroupRow.isolate).length > 0)

  // ② 生成纯 definition：不再公开 preset-extra-plan/官方 adapter Loader insert。
  const generatedDefinitionText = readFileSyncE(ASSET_DEFINITION_FILE_E, 'utf8')
  const generatedDoc = yaml.load(generatedDefinitionText, { schema })
  checkTrue('T9-3i 生成资产是纯 definition（无 insert wrapper/旧公开行）', generatedDoc.id === 'extra-plan' && !generatedDefinitionText.includes('insert:') && !generatedDefinitionText.includes('preset-extra-plan') && !generatedDefinitionText.includes("name: '@deepseek-ai/dsh-agent-preset'"))
  const generatedPlugins = generatedDoc.plugins
  checkTrue('T9-3j definition plugins 顶层为数组且与作者源 parsed plugins 深等', Array.isArray(generatedPlugins) && JSON.stringify(generatedPlugins) === JSON.stringify(rows))
  // 作者源是多文档：取第一文档（分隔行之前）再比，第二文档（角色）不属于主 definition。
  const assetFirstDocument = presetText.slice(0, presetText.search(/^---\s*$/m) === -1 ? presetText.length : presetText.search(/^---\s*$/m))
  const assetTop = assetFirstDocument.slice(assetFirstDocument.indexOf('- id: persona')).replace(/\n+$/, '')
  const genPluginsText = generatedDefinitionText.slice(generatedDefinitionText.indexOf('plugins:\n') + 9).replace(/\n+$/, '')
  const stripped = genPluginsText.split('\n').map((line) => (line.startsWith('  ') ? line.slice(2) : line)).join('\n')
  checkTrue('T9-3k definition plugins 文本逐字保留作者源注释/缩进语义', stripped === assetTop)
  // ③ settings 行 Config：13 项 descriptor 全映射（源码文本静态核对，12 项 extra-plan + 1 项装载期宿主行）+ 1 项装载期宿主行 descriptor 分组
  const settingsText = readFileSyncE(fileURLToPath(new URL('../../lib/settings.js', import.meta.url)), 'utf8')
  // 宿主字段链（default/volatile/step/min）的唯一实现已收进 lib/host/schema.js 的 fieldOf：
  // settings.js 只做「descriptor → schemaField → fieldOf」的委托，故两段源码都要核对（同样只取代码行）。
  const hostSchemaText = readFileSyncE(fileURLToPath(new URL('../../lib/host/schema.js', import.meta.url)), 'utf8')
  const hostPluginMountText = readFileSyncE(fileURLToPath(new URL('../../lib/host/plugin-mount.js', import.meta.url)), 'utf8')
  const codeLinesOf = (text) => text.split('\n').filter((line) => !line.trim().startsWith('//')).join('\n')
  // 只取代码行（剥注释），避免注释里的示例（如官方 maxParallelToolCalls 习语）混进字段集合。
  const settingsCodeOnly = codeLinesOf(settingsText)
  const hostSchemaCodeOnly = codeLinesOf(hostSchemaText)
  const hostPluginMountCodeOnly = codeLinesOf(hostPluginMountText)
  const extraDefinitions = SETTING_DEFINITIONS_E.filter((item) => item.group === SETTING_GROUPS_E.EXTRA_PLAN)
  const exploreDefinition = SETTING_DEFINITIONS_E.find((item) => item.key === 'exploreBudget')
  // 13 项 descriptor 逐个经 schemaField 映射成宿主字段，默认值取 descriptor、字段仍 volatile；
  // 只是 default/volatile 的字段链改由 lib/host/schema.js 的 fieldOf 承接（settings.js 内不得再出现第二份字段链）。
  checkTrue('T9-3l settings 行 Config 由 13 项 descriptor 映射构造，extra-plan 12 项均经 schemaField volatile',
    extraDefinitions.length === 12 &&
    settingsCodeOnly.includes('function schemaField(definition)') &&
    settingsCodeOnly.includes('SETTING_DEFINITIONS.map') &&
    /\breturn\s+fieldOf\(definition\)/.test(settingsCodeOnly) &&
    /toHostSchema\(\s*F\.objectOf\(/.test(settingsCodeOnly) &&
    hostSchemaCodeOnly.includes('return boxed(field.default(definition.defaultValue).volatile())') &&
    !settingsCodeOnly.includes('.volatile()'))
  // integer 字段带整数步进与下界，该约束由 fieldOf 的 integer 分支给出；
  // settings.js 侧必须仍把 descriptor 交给 fieldOf（既丢委托也丢约束都会红）。
  checkTrue('T9-3m exploreBudget descriptor 为整数字段默认 18，settings schema 统一使用 z.number().step(1).min(1)',
    exploreDefinition !== undefined && exploreDefinition.scalarType === 'integer' && exploreDefinition.defaultValue === 18 && exploreDefinition.ui.min === 1 && exploreDefinition.ui.step === 1 && settingsCodeOnly.includes('fieldOf(definition)') && hostSchemaCodeOnly.includes('field = z.number().step(1).min(1)'))
  const settingsCode = settingsCodeOnly
  // B2 后设置域不再本地实现 profile 事实：路径事实委托 lib/host/paths.js、服务键委托 lib/host/services.js。
  // 判据：①仍无 legacy settings.register / ExtraPlanSettingsSchema / 旧预设目录写入；②确实委托 host 层且无本地重复实现；
  // ③settings 策略仍经统一服务键配置（SERVICES.settings，不写裸 child.settings），fiber 仍取自宿主作用域
  //   （fiber 绑定随 bindPresentationPolicy 一起收进 lib/host/plugin-mount.js，故该处源码一并核对）。
  checkTrue('T9-3n settings.js 代码段委托 lib/host/paths.js 与 lib/host/services.js、无本地 profile 事实重复实现与 legacy settings.register/旧预设目录写入',
    !settingsCode.includes('settings.register') && !settingsCode.includes('ExtraPlanSettingsSchema') &&
    !settingsCode.includes('.agent-presets') &&
    settingsCode.includes("from './host/paths.js'") && settingsCode.includes("from './host/services.js'") &&
    settingsCode.includes('settingsPathContext(') &&
    /\babsoluteRoot\(\s*serviceGet\(\s*[A-Za-z_$][\w$]*\s*,\s*SERVICES\.profileContext\s*\)/.test(settingsCode) &&
    !settingsCode.includes('profileHomeFact') && !settingsCode.includes('profilePatchFact') && !settingsCode.includes('installAnchorFact') &&
    !/function\s+(?:absoluteRoot|rootFact|documentFact|sameRoot|settingsPathContext|configEditorServiceOf)\s*\(/.test(settingsCode) &&
    settingsCode.includes('bindPresentationPolicy(settingsService, host, { auto: false })') &&
    settingsCode.includes('scope.serviceOrProperty(SERVICES.settings)') &&
    !settingsCode.includes('child.settings.configure(') &&
    hostPluginMountCodeOnly.includes('const fiber = rawScope.fiber') &&
    hostPluginMountCodeOnly.includes('return settingsService.configure(presentation, fiber)'))
  check('T9-3o descriptor 分组：extra-plan 恰 12 项、host-rows 恰 1 项', EXTRA_PLAN_SETTING_DEFINITIONS_E.length + '|' + SETTING_DEFINITIONS_E.filter((item) => item.group === SETTING_GROUPS_E.HOST_ROWS).length, '12|1')
  checkTrue('T9-3p 新载体行 id/name 常量与当前规范一致', SETTINGS_ROW_ID_E === 'dsh-extra-plan-settings' && SETTINGS_ROW_NAME_E === 'dsh-extra-plan/settings')
  // ④ 读取 preset-sync 源码，供下方官方 adapter 接线核对。
  const presetSyncSource = readFileSyncE(fileURLToPath(new URL('../../lib/preset-sync.js', import.meta.url)), 'utf8')
  // ── ①c 空串零探针短路与验收者 pro 入口（[任务5] M1）──────────────────────
  {
    const mrRouting = (options) => createModelRouting({
      getPlannerModel: () => options.plannerModel,
      getOtherAgentModel: () => options.otherAgentModel,
      getCrossProviderPlannerModel: () => options.cross,
      getLlm: () => options.llm,
      getAgents: () => options.agents,
      getDiagPath: () => makeTmpDir('mr5-diag.jsonl'),
    })
    const mrParent = { session: { header: { id: 'mr5-parent' }, requestHeader: () => ({ config: { provider: 'mr5-provider', model: 'mr5-parent-model', maxTokens: 4096 } }) } }
    const mrAgents = { get: (id) => id === 'mr5-parent' ? mrParent : undefined }
    const mrChildAgent = (id, preset) => ({ session: { header: { id, origin: 'subagent', delegationDepth: 1, parentSession: 'mr5-parent', agentPreset: preset } } })
    const mrCountingLlm = (counts) => ({
      listProviders: () => { counts.listProviders += 1; return Promise.resolve([]) },
      listModels: () => { counts.listModels += 1; return Promise.resolve([]) },
      prepareCall: async () => { counts.prepareCall += 1; return { config: {}, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } } },
    })
    const mrMessageOf = (error) => String(error !== null && error !== undefined && error.message !== undefined ? error.message : error)
    // plannerModel 空串 + cross 为真：父 provider/model 即最终路由，零 provider 枚举/零探针。
    const mrPlanCounts = { listProviders: 0, listModels: 0, prepareCall: 0 }
    const mrPlanRouting = mrRouting({ plannerModel: '', otherAgentModel: '', cross: true, llm: mrCountingLlm(mrPlanCounts), agents: mrAgents })
    let mrPlanEntry = null
    let mrPlanError = ''
    try { mrPlanEntry = await mrPlanRouting.resolvePlannerEntry(mrChildAgent('mr5-planner', PLANNER_PRESET)) } catch (error) { mrPlanError = mrMessageOf(error) }
    checkTrue('MR6 plannerModel 空串且 cross 为真：零 llm 调用（listProviders/listModels/prepareCall 均 0）直接返回父 provider/model 且不抛',
      mrPlanError === '' && mrPlanEntry !== null && mrPlanEntry.provider === 'mr5-provider' && mrPlanEntry.model === 'mr5-parent-model' && mrPlanCounts.listProviders === 0 && mrPlanCounts.listModels === 0 && mrPlanCounts.prepareCall === 0)
    // otherAgentModel 空串 + cross 为真：同样零 llm 调用，父 fallback 即最终路由，不抛 NON_PLANNER_BLOCKED_REASON。
    const mrOtherCounts = { listProviders: 0, listModels: 0, prepareCall: 0 }
    const mrOtherRouting = mrRouting({ plannerModel: '', otherAgentModel: '', cross: true, llm: mrCountingLlm(mrOtherCounts), agents: mrAgents })
    let mrOtherEntry = null
    let mrOtherError = ''
    try { mrOtherEntry = await mrOtherRouting.resolveOtherAgentEntry(mrChildAgent('mr5-other', 'extra-plan-executor'), undefined, false) } catch (error) { mrOtherError = mrMessageOf(error) }
    checkTrue('MR7 otherAgentModel 空串且 cross 为真：零 llm 调用返回父 fallback 且不抛 NON_PLANNER_BLOCKED_REASON',
      mrOtherError !== NON_PLANNER_BLOCKED_REASON && mrOtherEntry !== null && mrOtherEntry.provider === 'mr5-provider' && mrOtherEntry.model === 'mr5-parent-model' && mrOtherCounts.listProviders === 0 && mrOtherCounts.listModels === 0 && mrOtherCounts.prepareCall === 0)
    // 验收者开关为真：复用 plannerModel 与跨提供商解析结果（maxTokens 仍取父 fallback）。
    const mrReviewerRouting = mrRouting({ plannerModel: 'mr5-planner-pro', otherAgentModel: '', cross: true, agents: mrAgents, llm: {
      listProviders: () => Promise.resolve([{ id: 'mr5-pro-provider', name: 'pro' }]),
      listModels: () => Promise.resolve([{ id: 'mr5-planner-pro' }]),
      prepareCall: async (config) => ({ config, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } }),
    } })
    let mrReviewerEntry = null
    let mrReviewerError = ''
    try { mrReviewerEntry = await mrReviewerRouting.resolveReviewerEntry(mrChildAgent('mr5-reviewer', 'extra-plan-reviewer'), undefined) } catch (error) { mrReviewerError = mrMessageOf(error) }
    checkTrue('MR8 reviewerUsesPlannerModel 为真：resolveReviewerEntry 返回 planner 侧模型与已完成探针的 provider',
      mrReviewerError === '' && mrReviewerEntry !== null && mrReviewerEntry.model === 'mr5-planner-pro' && mrReviewerEntry.provider === 'mr5-pro-provider')
    const reviewerRawIds = new Map([['reviewer-upper', 'MODEL'], ['reviewer-lower', 'model'], ['reviewer-mixed', 'MoDeL']])
    const reviewerCaseProbes = []
    const reviewerCaseRouting = createModelRouting({ getPlannerModel: (agent) => reviewerRawIds.get(agent.session.header.id), getOtherAgentModel: () => '', getCrossProviderPlannerModel: () => true,
      getAgents: () => mrAgents, getDiagPath: () => undefined, getLlm: () => ({
        listProviders: () => [{ id: 'mr5-pro-provider' }],
        listModels: () => [{ id: 'MODEL' }, { id: 'model' }],
        prepareCall: async (config) => {
          reviewerCaseProbes.push(config.model)
          return { config, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } }
        },
      }) })
    const caseUpper = await reviewerCaseRouting.resolveReviewerEntry(mrChildAgent('reviewer-upper', 'extra-plan-reviewer'))
    const caseLower = await reviewerCaseRouting.resolveReviewerEntry(mrChildAgent('reviewer-lower', 'extra-plan-reviewer'))
    const caseMixed = await reviewerCaseRouting.resolveReviewerEntry(mrChildAgent('reviewer-mixed', 'extra-plan-reviewer'))
    check('MR case 验收者保留准确 ID，歧义时直接继承主路由', [caseUpper.model, caseLower.model, caseMixed.model, caseLower.maxTokens, reviewerCaseProbes], ['MODEL', 'model', 'mr5-parent-model', 4096, ['MODEL', 'model']])
    const reviewerUniqueRouting = mrRouting({ plannerModel: 'MODEL', otherAgentModel: '', cross: true, agents: mrAgents, llm: {
      listProviders: () => [{ id: 'mr5-pro-provider' }], listModels: () => [{ id: 'model' }],
      prepareCall: async (config) => ({ config, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } }),
    } })
    const caseUnique = await reviewerUniqueRouting.resolveReviewerEntry(mrChildAgent('reviewer-unique', 'extra-plan-reviewer'))
    check('MR case 借用规划者的验收者采用唯一变体目录拼写', [caseUnique.provider, caseUnique.model, caseUnique.maxTokens], ['mr5-pro-provider', 'model', 4096])
    // 解析桩 rejection：不得把 rejection 抛给调用方，统一兜底父 fallback。
    const mrReviewerFailRouting = mrRouting({ plannerModel: 'mr5-planner-pro-fail', otherAgentModel: '', cross: true, agents: mrAgents, llm: {
      listProviders: () => Promise.resolve([{ id: 'mr5-pro-provider', name: 'pro' }]),
      listModels: () => Promise.resolve([{ id: 'mr5-planner-pro-fail' }]),
      prepareCall: async () => { throw new Error('mr5 probe boom') },
    } })
    let mrReviewerFailEntry = null
    let mrReviewerFailError = ''
    try { mrReviewerFailEntry = await mrReviewerFailRouting.resolveReviewerEntry(mrChildAgent('mr5-reviewer-fail', 'extra-plan-reviewer'), undefined) } catch (error) { mrReviewerFailError = mrMessageOf(error) }
    checkTrue('MR9 解析桩 rejection 时 resolveReviewerEntry 兜底父 fallback 且不抛出',
      mrReviewerFailError === '' && mrReviewerFailEntry !== null && mrReviewerFailEntry.provider === 'mr5-provider' && mrReviewerFailEntry.model === 'mr5-parent-model')
    // MR10/MR11：同 plannerModel/cross/顶层 provider 但主会话 model/maxTokens 不同时，
    // 新验收者不得复用旧缓存值（成功路径与失败兜底路径都验）。
    const mrParentA = { session: { header: { id: 'mr10-parent-a' }, requestHeader: () => ({ config: { provider: 'mr10-provider', model: 'mr10-model-a', maxTokens: 4096, reasoningEffort: 'high' } }) } }
    const mrParentB = { session: { header: { id: 'mr10-parent-b' }, requestHeader: () => ({ config: { provider: 'mr10-provider', model: 'mr10-model-b', maxTokens: 8192 } }) } }
    const mr10Agents = { get: (id) => id === 'mr10-parent-a' ? mrParentA : id === 'mr10-parent-b' ? mrParentB : undefined }
    const mr10Child = (id, parentSession) => ({ session: { header: { id, origin: 'subagent', delegationDepth: 1, parentSession, agentPreset: 'extra-plan-reviewer' } } })
    const mr10Routing = mrRouting({ plannerModel: 'mr10-pro', otherAgentModel: '', cross: true, agents: mr10Agents, llm: {
      listProviders: () => Promise.resolve([{ id: 'mr10-pro-provider', name: 'pro' }]),
      listModels: () => Promise.resolve([{ id: 'mr10-pro' }]),
      prepareCall: async (config) => ({ config, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } }),
    } })
    const mr10EntryA = await mr10Routing.resolveReviewerEntry(mr10Child('mr10-reviewer-a', 'mr10-parent-a'), undefined)
    const mr10EntryB = await mr10Routing.resolveReviewerEntry(mr10Child('mr10-reviewer-b', 'mr10-parent-b'), undefined)
    checkTrue('MR10 验收者目标模型相同，额度仍由各自父配置提供',
      mr10EntryA !== null && mr10EntryB !== null && mr10EntryA.provider === 'mr10-pro-provider' && mr10EntryB.provider === 'mr10-pro-provider' && mr10EntryA.model === 'mr10-pro' && mr10EntryB.model === 'mr10-pro' && mr10EntryA.maxTokens === 4096 && mr10EntryB.maxTokens === 8192)
    // 失败兜底结果也不得跨主会话 model 串味：父 A 兜底后换父 B，新验收者拿父 B 的 model。
    const mr10FailRouting = mrRouting({ plannerModel: 'mr10-pro-fail', otherAgentModel: '', cross: true, agents: mr10Agents, llm: {
      listProviders: () => Promise.resolve([{ id: 'mr10-pro-provider', name: 'pro' }]),
      listModels: () => Promise.resolve([{ id: 'mr10-pro-fail' }]),
      prepareCall: async () => { throw new Error('mr10 probe boom') },
    } })
    const mr10FailA = await mr10FailRouting.resolveReviewerEntry(mr10Child('mr10-fail-a', 'mr10-parent-a'), undefined)
    const mr10FailB = await mr10FailRouting.resolveReviewerEntry(mr10Child('mr10-fail-b', 'mr10-parent-b'), undefined)
    const inheritedAttempts = []
    const mrUnsupported = mrRouting({ plannerModel: 'mr10-pro-fail', otherAgentModel: '', cross: true, agents: mr10Agents, llm: {
      listProviders: () => [{ id: 'mr10-pro-provider' }],
      listModels: () => [{ id: 'mr10-pro-fail' }],
      prepareCall: async (config) => {
        inheritedAttempts.push(config.model)
        if (config.reasoningEffort === 'xhigh') throw Object.assign(new Error('unsupported effort'), { code: 'UNSUPPORTED_REASONING_EFFORT' })
        return { config, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } }
      },
    } })
    let inherited
    try { inherited = await mrUnsupported.resolveReviewerEntry(mr10Child('mr10-unsupported', 'mr10-parent-a'), undefined, 'xhigh') } catch {}
    check('MR 验收者候选不支持 xhigh 时完整继承主会话模型和档位', [inherited?.provider ?? null, inherited?.model ?? null, inherited?.reasoningEffort ?? null, inheritedAttempts], ['mr10-provider', 'mr10-model-a', 'high', ['mr10-pro-fail']])
    const mrSingleAttempts = []
    const mrSingle = mrRouting({ plannerModel: '', otherAgentModel: 'mr10-other', cross: false, agents: mr10Agents, llm: {
      listModels: () => [{ id: 'mr10-other' }],
      resolveCallConfig: async (config) => {
        mrSingleAttempts.push([config.model, config.reasoningEffort])
        throw Object.assign(new Error('unsupported effort'), { code: 'UNSUPPORTED_REASONING_EFFORT' })
      },
    } })
    const mrFollowA = await mrSingle.resolveReviewerEntry(mr10Child('mr-single-follow', 'mr10-parent-a'), undefined, 'xhigh')
    const mrFollowB = await mrSingle.resolveReviewerEntry(mr10Child('mr-single-unset', 'mr10-parent-b'), undefined, 'xhigh')
    const mrNoFollow = await mrSingle.resolveOtherAgentEntry(mr10Child('mr-single-other', 'mr10-parent-a'), undefined, false, 'medium')
    check('MR 单 provider 跟随规划者校验仅档位、不跟随校验普通模型；失败成对回退且保持主档位省略态',
      [mrFollowA.model, mrFollowA.reasoningEffort, mrFollowB.model, mrFollowB.reasoningEffort, mrNoFollow.model, mrNoFollow.reasoningEffort, mrSingleAttempts],
      ['mr10-model-a', 'high', 'mr10-model-b', '', 'mr10-model-a', 'high', [['mr10-model-a', 'xhigh'], ['mr10-model-b', 'xhigh'], ['mr10-other', 'medium']]])
    checkTrue('MR11 普通失败兜底仍取各自父模型',
      mr10FailA !== null && mr10FailB !== null && mr10FailA.provider === 'mr10-provider' && mr10FailA.model === 'mr10-model-a' && mr10FailB.provider === 'mr10-provider' && mr10FailB.model === 'mr10-model-b')
  }

  // 登记点从「await child.plugin(officialAgentPreset)」收进 lib/host/plugin-mount.js 的 mountPlugin（宿主 ctx.plugin
  // 同步交出可释放句柄，等待语义落在句柄 dispose 上），官方包的动态加载收进 lib/host/agent-preset.js。
  // 判据：preset-sync 把官方 adapter 交给唯一挂载点、由 host 层加载官方包并 await 释放，
  // 且仍无自建 registry——丢挂载、丢官方 adapter、自建 registry 都会红。
  const hostAgentPresetText = readFileSyncE(fileURLToPath(new URL('../../lib/host/agent-preset.js', import.meta.url)), 'utf8')
  const officialAdapterMount = /\bmountPlugin\(\s*port\s*,\s*officialAgentPreset\s*,/.test(presetSyncSource)
  const officialAdapterLoad = /\bloadAgentPresetAdapter\(\s*installAnchor\s*\)/.test(presetSyncSource) && presetSyncSource.includes("from './host/agent-preset.js'")
  const officialAdapterRegistration = /\brawScope\.plugin\(\s*plugin\s*(?:,\s*config\s*)?\)/.test(hostPluginMountCodeOnly)
  const officialAdapterDispose = presetSyncSource.includes('disposeAdapterHandles(mounted)')
  checkTrue('T9-3t preset-sync 通过 mountPresetSync/官方 adapter 经 lib/host 挂载，不实现 registry', presetSyncSource.includes('export function mountPresetSync') && officialAdapterMount && officialAdapterLoad && officialAdapterRegistration && officialAdapterDispose && hostAgentPresetText.includes("'@deepseek-ai/dsh-agent-preset'") && !presetSyncSource.includes('agentPresets.register('))
}

// ── M9：验收者取消/重试/双signal/迟到及生产预审接线补证 ───────────────
{
  const m9Parent = { session: { header: { id: 'm9-parent' }, requestHeader: () => ({ config: { provider: 'm9-parent-provider', model: 'm9-parent-model', maxTokens: 4096 } }) } }
  const m9Child = (id) => ({ session: { header: { id, origin: 'subagent', delegationDepth: 1, parentSession: 'm9-parent', agentPreset: 'extra-plan-reviewer' } } })
  const m9Agents = { get: (id) => id === 'm9-parent' ? m9Parent : undefined }
  const m9Routing = (plannerModel, llm, getModelProbeTimeoutSeconds) => createModelRouting({
    getModelProbeTimeoutSeconds,
    getPlannerModel: () => plannerModel,
    getOtherAgentModel: () => '',
    getCrossProviderPlannerModel: () => true,
    getLlm: () => llm,
    getAgents: () => m9Agents,
    getDiagPath: () => makeTmpDir('m9-reviewer-diag'),
  })
  let m9CancelRelease
  let m9CancelModelCalls = 0
  let m9TimeoutSeconds = 3
  const m9TimeoutReads = []
  const m9CancelRouting = m9Routing('m9-cancel-target', {
    listProviders: () => Promise.resolve([{ id: 'm9-cancel-provider', name: 'cancel' }]),
    listModels: () => {
      m9CancelModelCalls += 1
      if (m9CancelModelCalls === 1) return new Promise((resolve) => { m9CancelRelease = () => resolve([{ id: 'm9-cancel-target' }]) })
      return Promise.resolve([{ id: 'm9-cancel-target' }])
    },
    prepareCall: async (config) => ({ config, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } }),
  }, () => { m9TimeoutReads.push(m9TimeoutSeconds); return m9TimeoutSeconds })
  const m9CancelAgent = m9Child('m9-reviewer-cancel')
  const m9CancelController = new AbortController()
  const m9CancelPending = m9CancelRouting.resolveReviewerEntry(m9CancelAgent, m9CancelController.signal)
  await new Promise((resolve) => setImmediate(resolve))
  const m9CancelReason = new Error('m9 reviewer cancel')
  m9CancelController.abort(m9CancelReason)
  if (typeof m9CancelRelease === 'function') m9CancelRelease()
  let m9CancelError = ''
  let m9CancelObserved
  try { await m9CancelPending } catch (error) { m9CancelObserved = error; m9CancelError = String(error && error.message || error) }
  m9TimeoutSeconds = 7
  const m9RetryEntry = await m9CancelRouting.resolveReviewerEntry(m9CancelAgent, new AbortController().signal)
  const m9CachedEntry = await m9CancelRouting.resolveReviewerEntry(m9CancelAgent, undefined)
  checkTrue('M9 reviewer 同实例取消重读 7、稳定缓存不重新读取', m9RetryEntry === m9CachedEntry && isDeepStrictEqual(m9TimeoutReads, [3, 7]))
  checkTrue('M9 reviewer 取消原样传播、取消条目可重试且不复用半成品', m9CancelObserved === m9CancelReason && m9CancelError.includes('m9 reviewer cancel') && m9RetryEntry.provider === 'm9-cancel-provider' && m9RetryEntry.model === 'm9-cancel-target' && m9RetryEntry.maxTokens === 4096 && m9CancelModelCalls === 2)
  const m9PreCancelCounts = { providers: 0, models: 0, prepare: 0 }
  const m9PreCancelRouting = m9Routing('m9-pre-cancel-target', {
    listProviders: () => { m9PreCancelCounts.providers += 1; return Promise.resolve([{ id: 'm9-pre-cancel-provider', name: 'pre-cancel' }]) },
    listModels: () => { m9PreCancelCounts.models += 1; return Promise.resolve([{ id: 'm9-pre-cancel-target' }]) },
    prepareCall: async (config) => { m9PreCancelCounts.prepare += 1; return { config, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } } },
  })
  const m9PreCancelMissController = new AbortController()
  const m9PreCancelMissReason = new Error('m9 pre-cancel miss')
  m9PreCancelMissController.abort(m9PreCancelMissReason)
  let m9PreCancelMissObserved
  try { await m9PreCancelRouting.resolveReviewerEntry(m9Child('m9-reviewer-pre-cancel-miss'), m9PreCancelMissController.signal) } catch (error) { m9PreCancelMissObserved = error }
  const m9PreCancelMissZero = m9PreCancelCounts.providers === 0 && m9PreCancelCounts.models === 0 && m9PreCancelCounts.prepare === 0
  const m9PreCancelWarmAgent = m9Child('m9-reviewer-pre-cancel-warm')
  const m9PreCancelWarm = await m9PreCancelRouting.resolveReviewerEntry(m9PreCancelWarmAgent, undefined)
  const m9PreCancelHitCounts = { ...m9PreCancelCounts }
  const m9PreCancelHitController = new AbortController()
  const m9PreCancelHitReason = new Error('m9 pre-cancel hit')
  m9PreCancelHitController.abort(m9PreCancelHitReason)
  let m9PreCancelHitObserved
  try { await m9PreCancelRouting.resolveReviewerEntry(m9PreCancelWarmAgent, m9PreCancelHitController.signal) } catch (error) { m9PreCancelHitObserved = error }
  checkTrue('M9 reviewer cache miss/hit 预取消：Error原对象传播且零枚举/prepare', m9PreCancelMissObserved === m9PreCancelMissReason && m9PreCancelMissZero && m9PreCancelWarm.provider === 'm9-pre-cancel-provider' && m9PreCancelHitObserved === m9PreCancelHitReason && m9PreCancelCounts.providers === m9PreCancelHitCounts.providers && m9PreCancelCounts.models === m9PreCancelHitCounts.models && m9PreCancelCounts.prepare === m9PreCancelHitCounts.prepare)
  const m9DoubleCounts = { providers: 0, models: 0, prepare: 0 }
  const m9DoubleRouting = m9Routing('m9-double-target', {
    listProviders: () => { m9DoubleCounts.providers += 1; return Promise.resolve([{ id: 'm9-double-provider', name: 'double' }]) },
    listModels: () => { m9DoubleCounts.models += 1; return Promise.resolve([{ id: 'm9-double-target' }]) },
    prepareCall: async (config) => { m9DoubleCounts.prepare += 1; return { config, stream: async function* () { yield { type: 'finish', reason: { kind: 'stop' } } } } },
  })
  const m9DoubleSignal = new AbortController().signal
  const m9DoubleAgent = m9Child('m9-reviewer-double-a')
  const [m9DoubleA, m9DoubleB] = await Promise.all([m9DoubleRouting.resolveReviewerEntry(m9DoubleAgent, m9DoubleSignal), m9DoubleRouting.resolveReviewerEntry(m9DoubleAgent, m9DoubleSignal)])
  checkTrue('M9 reviewer 同 Agent 同 signal 只跑一次启动期预审', m9DoubleA.provider === 'm9-double-provider' && m9DoubleB.provider === 'm9-double-provider' && m9DoubleA.model === m9DoubleB.model && m9DoubleCounts.providers === 1 && m9DoubleCounts.models === 1 && m9DoubleCounts.prepare === 1)
  const m9LateReleases = new Map()
  let m9LateProviderCalls = 0
  let m9LatePrepareCalls = 0
  const m9LateRouting = m9Routing('m9-late-target', {
    listProviders: () => { m9LateProviderCalls += 1; const id = m9LateProviderCalls === 1 ? 'm9-late-a' : 'm9-late-b'; return Promise.resolve([{ id, name: id }]) },
    listModels: () => Promise.resolve([{ id: 'm9-late-target' }]),
    prepareCall: async (config) => {
      m9LatePrepareCalls += 1
      return { config, stream: async function* () { await new Promise((resolve) => { m9LateReleases.set(config.provider, resolve) }); yield { type: 'finish', reason: { kind: 'stop' } } } }
    },
  })
  const m9LateControllerA = new AbortController()
  const m9LateControllerB = new AbortController()
  const m9LateAgentB = m9Child('m9-reviewer-late-b')
  const m9LatePendingA = m9LateRouting.resolveReviewerEntry(m9LateAgentB, m9LateControllerA.signal)
  const m9LatePendingB = m9LateRouting.resolveReviewerEntry(m9LateAgentB, m9LateControllerB.signal)
  let m9LateError = ''
  let m9LateObservedError
  let m9LateBEntry = null
  let m9LateBError
  let m9LateBSettled = false
  const m9LateObservedA = m9LatePendingA.catch((error) => { m9LateObservedError = error; m9LateError = String(error && error.message || error); return null })
  const m9LateObservedB = m9LatePendingB.then((entry) => { m9LateBSettled = true; m9LateBEntry = entry; return entry }, (error) => { m9LateBSettled = true; m9LateBError = error; return null })
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve))
  const m9LateReason = new Error('m9 late cancelled')
  m9LateControllerA.abort(m9LateReason)
  for (let i = 0; i < 3; i += 1) await new Promise((resolve) => setImmediate(resolve))
  const m9LateBStillPending = !m9LateBSettled
  if (typeof m9LateReleases.get('m9-late-b') === 'function') m9LateReleases.get('m9-late-b')()
  await m9LateObservedB
  const m9LateEntryB = m9LateBEntry
  if (typeof m9LateReleases.get('m9-late-a') === 'function') m9LateReleases.get('m9-late-a')()
  await m9LateObservedA
  let m9LateCached = null
  if (m9LateEntryB !== null) m9LateCached = await m9LateRouting.resolveReviewerEntry(m9LateAgentB, m9LateControllerB.signal)
  checkTrue('M9 reviewer 迟到结果不覆盖新entry：A/B同时pending，取消A不影响B且缓存仍为B', m9LateObservedError === m9LateReason && m9LateControllerA.signal !== m9LateControllerB.signal && !m9LateControllerB.signal.aborted && m9LateBStillPending && m9LateBError === undefined && m9LateError.includes('m9 late cancelled') && m9LateEntryB !== null && m9LateEntryB.provider === 'm9-late-b' && m9LateCached !== null && m9LateCached.provider === 'm9-late-b' && m9LateProviderCalls === 2 && m9LatePrepareCalls === 2)
  let m9GateNextCalls = 0
  const m9GateNext = () => { m9GateNextCalls += 1 }
  const m9FreeResult = preExecute(harness, plannerAgent, 'run_code', { code: "await tools.save_plan({ plan: 'm9', checklist: 'm9' })", description: 'M9 FREE_TOOLS 实际放行' }, undefined, m9GateNext)
  const m9NonFreeResult = preExecute(harness, plannerAgent, 'run_code', { code: 'await tools.write({})', description: 'M9 非 FREE_TOOLS 实际拒绝' }, undefined, m9GateNext)
  checkTrue('M9 生产pre-execute实际复用FREE_TOOLS组预审：可执行放行/拒绝且next仅一次', m9FreeResult.kind === 'allow' && m9NonFreeResult.kind === 'deny' && m9GateNextCalls === 1)
  const m9PureDecision = { kind: 'enter', messages: [gateInstructions('m9-new-decision'), gateCatalog([{ name: 'm9-skill', description: 'new' }]), gateMessage('user-message')] }
  const m9PureFiltered = filterBootstrapContextDecision(m9PureDecision, true)
  checkTrue('M9 CG 纯例只接收新增decision并过滤两类来源，不传完整历史request', m9PureFiltered !== m9PureDecision && m9PureFiltered.messages.length === 1 && m9PureFiltered.messages[0].source.kind === 'user-message')
  const m9PluginSource = readFileSync(PLUGIN_PATH, 'utf8')
  checkTrue('M9 FREE_TOOLS与生产pre-execute接线仍指向共享组预审、无私有复制', decisions.FREE_TOOLS instanceof Set && [...decisions.FREE_TOOLS].join('|') === 'save_plan|edit_plan_draft' && m9PluginSource.includes('runCodeGroupDenyReason') && m9PluginSource.includes('FREE_TOOLS') && !/function\s+runCodeGroupDenyReason/.test(m9PluginSource))
}

output.summary(pass, fail)
process.exit(fail === 0 ? 0 : 1)
