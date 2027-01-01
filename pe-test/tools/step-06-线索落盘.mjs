// save_probe 注册、路线闸门、planner 预算、持久化与故障注入回归：
// 注册保持 save_probe/save_plan 的角色可见性；闸门覆盖 none/main/executor/plan 四种路线与
// answered/skipped/cancelled/channel-error 四种结果（统一由 extra_plan_gate 驱动）：cancelled 清空闸门
// 状态（route 回 none、purpose 归零、clarified 复位），skipped 与 channel-error 不改动既有状态；
// DEFAULT_EXPLORE_BUDGET 个成功配对耗尽预算且 save_plan 不豁免。持久化覆盖
// 单次双写/单写、失败阶段与有限清理及各 fs 依赖注入；不扫描/恢复 journal；持久化用依赖注入，绝对文件只读探针和 O1 时钟各在独立同步临界区模拟并恢复。
import { pathToFileURL, fileURLToPath } from 'node:url'
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync, renameSync, unlinkSync, lstatSync, rmdirSync, realpathSync, symlinkSync } from 'node:fs'
import { makeFixtureDir } from '../_shared/workspace-paths.mjs'
import { createPathContext, resolveWorkspacePath } from '../../lib/path-policy.js'
import { pathContextFor } from '../../lib/host/paths.js'
import { additionalWorkspaceRootsOf } from '../../lib/host/workspace-roots.js'
import { renderProbeMarkdown } from '../../lib/save-contract.js'
// save_plan 新契约：spec 规范化/渲染/锚点反查/源核实均为公开实现，夹具按真实执行口径复用而不复制实现。
import { normalizeSpec as normalizeG3Spec } from '../../lib/save-plan-spec.js'
import { parseAnchorRange, parseLocation, pathKey } from '../../lib/save-plan-shared-checks.js'
import { renderPlanMarkdown as renderG3PlanMarkdown, renderChecklistMarkdown as renderG3ChecklistMarkdown } from '../../lib/save-plan-render.js'
import { createSourceEntryResolver as createG3SourceResolver, anchorLookupPoint as lookupG3Anchor, isProbeEvidenceReport, pathContextOf, verifyPlanSources as verifyG3PlanSources, verifyProbeEvidenceRef } from '../../lib/save-source-verification.js'
import { parseTaskDocument as parseG3TaskDocument } from '../../lib/save-plan-markdown-parser.js'
import { dirname, join, relative as pathRelative, sep } from 'node:path'

const PLUGIN_PATH = fileURLToPath(new URL('../../index.js', import.meta.url))
import { registerHostDeps } from '../_shared/host-deps.mjs'
import { createOutput, recordTestAnomaly, summarizeValue } from '../_shared/test-output.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { host: true })
// 独立入口先检查显式安装前缀；内部原文执行仍使用隔离夹具。
const clueFixture = makeFixtureDir({ label: 'clue' })
const isolatedDshHome = clueFixture.home
const CLUE_INSTALL_ROOT = typeof process.env.DSH_INSTALL_ROOT === 'string' && process.env.DSH_INSTALL_ROOT.trim() !== '' ? process.env.DSH_INSTALL_ROOT.trim() : null
const CLUE_INSTALL_ANCHOR = CLUE_INSTALL_ROOT === null ? null : join(CLUE_INSTALL_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
const makeWTemp = (label) => { const safe = String(label).replace(/[^A-Za-z0-9_-]+/g, '-'); const dir = join(isolatedDshHome, 'tmp', safe); mkdirSync(dir, { recursive: true }); return dir }
const previousDshHome = process.env.DSH_HOME
const previousConfigPath = process.env.DSH_EXTRA_PLAN_CONFIG_PATH
const previousTemp = process.env.TEMP
const previousTmp = process.env.TMP
const previousTmpDir = process.env.TMPDIR

// ── 测试隔离（构造期配置读取）─────────────────────────
// live-config 构造期会无条件读盘一次（优先 DSH_EXTRA_PLAN_CONFIG_PATH，否则读取 settings 行的
// configEditor.documentPath）。本脚本各 plugin.apply 都传入 config 快照（如
// anchoredBootstrap: false），若命中现场真值，按入参硬编码的期望会被现场配置污染；因此在
// 【插件 import 之前】将 DSH_HOME 指向空临时目录并清空 DSH_EXTRA_PLAN_CONFIG_PATH，使
// 构造期读盘失败，各实例回退到自己的 fallbackDefaults（即 apply 入参）。
// 测试结束（包括 process.exit 与异常退出路径）由 process.on('exit') 恢复原值并删除临时目录。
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
  try { clueFixture.cleanup() } catch (error) { console.error('FAIL  step-06 清理夹具 ' + clueFixture.root + ':', error); if (!process.exitCode) process.exitCode = 1 }
}
process.on('exit', restoreIsolatedEnv)
process.env.DSH_HOME = isolatedDshHome
process.env.TEMP = clueFixture.temp
process.env.TMP = clueFixture.temp
process.env.TMPDIR = clueFixture.temp
await registerHostDeps()
delete process.env.DSH_EXTRA_PLAN_CONFIG_PATH

const plugin = await import(pathToFileURL(PLUGIN_PATH).href)
const saveContractNamespace = await import(pathToFileURL(fileURLToPath(new URL('../../lib/save-contract.js', import.meta.url))).href)
const { saveArtifactBase } = saveContractNamespace
const { validateSavePlanContract } = await import(pathToFileURL(fileURLToPath(new URL('../../lib/save-plan-validation.js', import.meta.url))).href)
const { validateProbe } = await import(pathToFileURL(fileURLToPath(new URL('../../lib/save-probe-validation.js', import.meta.url))).href)
const saveFactories = await import(pathToFileURL(fileURLToPath(new URL('../../lib/save-tool-factories.js', import.meta.url))).href)
const { createSaveToolFactories, preparePlanDocuments } = saveFactories
import { DEFAULT_EXPLORE_BUDGET } from '../../lib/preset-defaults.generated.js'
const { parsePresetYaml } = await import('../../lib/preset-settings.js')
import { createGateRuntime } from '../../lib/gate-words.js'
const { deriveFlowState, FREE_TOOLS } = plugin.decisions

// ── 闸门词注入（与 step-04 同口径） ──────────────────────────────────────
// 插件在 apply 里对 config.gateWords 做整组严格校验：缺失/非法同步抛错。故所有 harness
// 必须先从【资产 YAML】解析 extra-plan config，再合并 gateWords 后 apply——测试不手写词值。
const ASSET_AGENT_FILE = fileURLToPath(new URL('../../assets/presets/extra-plan/agent.cordis.yml', import.meta.url))
function flattenRows(list) {
  const out = []
  for (const row of list) {
    if (row === null || typeof row !== 'object') continue
    out.push(row)
    if (row.group === true && Array.isArray(row.config)) out.push(...flattenRows(row.config))
  }
  return out
}
const assetExtraPlanConfig = flattenRows(parsePresetYaml(readFileSync(ASSET_AGENT_FILE, 'utf8'))).find((row) => row.id === 'extra-plan').config
const assetGateWords = assetExtraPlanConfig.gateWords
const gateRuntime = createGateRuntime(assetGateWords)
/** 合并资产 YAML 的 gateWords（调用方显式值优先，便于坏配置用例覆盖）。 */
function withGateWords(config) { return { gateWords: assetGateWords, ...config } }
/** ctx.systemPrompt mock：记录 variable 注册（当前 agent scope，恰 7 个）。 */
function systemPromptMock(registry) {
  return { variable: (name, provider) => { registry.push({ name, provider }); return () => {} } }
}

// P0-3：持久化函数直连导入（故障注入用；与 index.js 注入给 save 工具工厂的是同一模块实例）
const PERSISTENCE_PATH = fileURLToPath(new URL('../../lib/save-persistence.js', import.meta.url))
const { atomicCommit: atomicCommitRaw, atomicReplace: atomicReplaceRaw } = await import(pathToFileURL(PERSISTENCE_PATH).href)
const { createPlanDraftToolFactories } = await import('../../lib/plan-draft-tool.js')
function pathContextForDir(dir) { return createPathContext({ workspaceRoot: dir }) }
// ── G4 多目录最小档回归：额外根选根、相对锚定、前缀拒绝、重叠剔除、租约释放、失败降级 ──
// 定义在夹具工具旁，调用放在汇总前：此时 pass/fail/output 与各夹具均已就绪；既有单根用例与断言不变。
async function runMultiRootMinimalCases() {
  const captureError = (fn) => { try { fn(); return null } catch (error) { return error } }
  const realDir = (label) => realpathSync(makeWTemp(label))
  const mainRoot = realDir('g4-multidir-main')
  const extraRoot = realDir('g4-multidir-extra')
  const mainSibling = realDir('g4-multidir-main-sibling')
  const extraSibling = realDir('g4-multidir-extra-sibling')
  const deepRoot = join(extraRoot, 'deep')
  mkdirSync(deepRoot, { recursive: true })

  // 一、额外根内绝对路径被 resolveWorkspacePath 接受并取该根（root/relativePath 正确）；主 W 内仍取主 W；多额外根取最长前缀。
  const context = createPathContext({ workspaceRoot: mainRoot, additionalWorkspaceRoots: [extraRoot] })
  const inExtra = resolveWorkspacePath(context, join(extraRoot, 'reports', 'a.md'))
  check('G4 额外根内绝对路径取该额外根', [inExtra.kind, inExtra.root, inExtra.relativePath, inExtra.path], ['workspace', extraRoot, join('reports', 'a.md'), join(extraRoot, 'reports', 'a.md')])
  const inMain = resolveWorkspacePath(context, join(mainRoot, 'notes', 'b.md'))
  check('G4 主 W 内绝对路径仍取主 W', [inMain.kind, inMain.root, inMain.relativePath], ['workspace', mainRoot, join('notes', 'b.md')])
  const nestedContext = createPathContext({ workspaceRoot: mainRoot, additionalWorkspaceRoots: [extraRoot, deepRoot] })
  const inDeep = resolveWorkspacePath(nestedContext, join(deepRoot, 'leaf.md'))
  check('G4 多个额外根时绝对路径取最长前缀根', [inDeep.root, inDeep.relativePath], [deepRoot, 'leaf.md'])
  const inOuter = resolveWorkspacePath(nestedContext, join(extraRoot, 'top.md'))
  check('G4 额外根外层文件仍取外层额外根', [inOuter.root, inOuter.relativePath], [extraRoot, 'top.md'])

  // 二、相对路径仍只锚主 W；相对穿越到额外根同样越界。
  const relativeTarget = resolveWorkspacePath(context, 'drafts/note.md')
  check('G4 相对路径仍锚主 W', [relativeTarget.root, relativeTarget.path, relativeTarget.relativePath], [mainRoot, join(mainRoot, 'drafts', 'note.md'), join('drafts', 'note.md')])
  const relativeEscape = captureError(() => resolveWorkspacePath(context, pathRelative(mainRoot, join(extraRoot, 'via-relative.md'))))
  checkTrue('G4 相对路径穿越到额外根仍被拒 ROOT_ESCAPE', relativeEscape?.code === 'ROOT_ESCAPE')

  // 三、前缀相似兄弟目录：主 W 与额外根各自的后缀兄弟目录都不被授权。
  const mainSiblingError = captureError(() => resolveWorkspacePath(context, join(mainSibling, 'leak.md')))
  checkTrue('G4 主 W 前缀相似兄弟目录被拒 ROOT_ESCAPE', mainSiblingError?.code === 'ROOT_ESCAPE' && mainSiblingError.message.includes('[path-policy:ROOT_ESCAPE]'))
  const extraSiblingError = captureError(() => resolveWorkspacePath(context, join(extraSibling, 'leak.md')))
  checkTrue('G4 额外根前缀相似兄弟目录被拒 ROOT_ESCAPE', extraSiblingError?.code === 'ROOT_ESCAPE' && extraSiblingError.message.includes('[path-policy:ROOT_ESCAPE]'))

  // 四、pathContextFor：与 H（hostDataRoot）/installRoot 重叠的额外根被剔除；被剔除者不参与 installRoot 能力推导。
  const hostHome = realDir('g4-multidir-host-home')
  const installRoot = realDir('g4-multidir-install-root')
  const hostChild = join(hostHome, 'inside-host-data')
  const installChild = join(installRoot, 'node_modules')
  mkdirSync(hostChild, { recursive: true })
  mkdirSync(installChild, { recursive: true })
  const hostCtx = { get(key) { return key === 'profileContext' ? { home: hostHome, installAnchor: join(installRoot, 'package.json') } : undefined } }
  const isolatedHomeBefore = process.env.DSH_HOME
  let hostPathContext = null
  try {
    process.env.DSH_HOME = hostHome
    hostPathContext = pathContextFor(hostCtx, mainRoot, [extraRoot, hostHome, hostChild, installRoot, installChild])
  } finally {
    process.env.DSH_HOME = isolatedHomeBefore
  }
  checkTrue('G4 pathContextFor 生成含额外根的上下文', hostPathContext !== null && hostPathContext.workspaceRoot === mainRoot && hostPathContext.hostDataRoot === hostHome)
  check('G4 与 H/installRoot 重叠的额外根被剔除', hostPathContext?.additionalWorkspaceRoots, [extraRoot])
  checkTrue('G4 剔除重叠额外根后 installRoot 只读能力仍登记', hostPathContext?.hostCapabilities?.installRoot?.path === installRoot && hostPathContext.hostCapabilities.installRoot.access === 'read')
  const keptTarget = resolveWorkspacePath(hostPathContext, join(extraRoot, 'kept.md'))
  check('G4 剔除后未重叠的额外根仍可绝对取根', [keptTarget.root, keptTarget.relativePath], [extraRoot, 'kept.md'])
  const hostOverlapError = captureError(() => resolveWorkspacePath(hostPathContext, join(hostChild, 'leak.md')))
  checkTrue('G4 被剔除的 H 重叠根不再授权（ROOT_ESCAPE）', hostOverlapError?.code === 'ROOT_ESCAPE')
  const installOverlapError = captureError(() => resolveWorkspacePath(hostPathContext, join(installChild, 'leak.md')))
  checkTrue('G4 被剔除的 installRoot 重叠根不再授权（ROOT_ESCAPE）', installOverlapError?.code === 'ROOT_ESCAPE')

  // 五、observeSession 成功路径：租约恰释放一次（Symbol.dispose 优先，不重复调用 dispose），返回冻结纯字符串数组。
  const releaseCounts = { observed: 0, symbols: 0, disposals: 0 }
  const visibleLease = {
    data: { getState(key) { return key === 'environment' ? { meta: { error: false }, value: { id: 'env-visible' } } : undefined } },
    [Symbol.dispose]() { releaseCounts.symbols += 1 },
    dispose() { releaseCounts.disposals += 1 },
  }
  const visibleHost = {
    get(key) {
      if (key === 'sessionQuery') return { observeSession: async () => { releaseCounts.observed += 1; return visibleLease } }
      if (key === 'workspaceRegistry') return { environments: new Map([['env-visible', { resources: [{ path: mainRoot }, { path: 'relative-ignored' }, { path: extraRoot }, { path: deepRoot }, { path: 42 }] }]]) }
      return undefined
    },
  }
  const hostRoots = await additionalWorkspaceRootsOf(visibleHost, 'g4-session', { cwd: mainRoot })
  check('G4 ROOT-ISOLATION 物理候选保留显式父子根，最终只留合法父根',
    [hostRoots, pathContextFor(undefined, mainRoot, hostRoots)?.additionalWorkspaceRoots], [[extraRoot, deepRoot], [extraRoot]])
  check('G4 observeSession lease 恰释放一次且优先 Symbol.dispose', [releaseCounts.observed, releaseCounts.symbols, releaseCounts.disposals], [1, 1, 0])
  checkTrue('G4 额外根结果为冻结的纯字符串数组', Object.isFrozen(hostRoots) && hostRoots.every((root) => typeof root === 'string'))

  // 保存/草稿工具额外根接线加固：pathContextOf 合并结果须与三参 pathContextFor 同口径；exec helper 先取候选根再经 pathContextFor 剔除 W/H/installRoot 重叠根。
  const overlapExec = { agent: { session: { header: { id: 'g4-exec-session', cwd: mainRoot } } } }
  try {
    process.env.DSH_HOME = hostHome
    const mergedContext = pathContextOf(mainRoot, () => pathContextFor(hostCtx, mainRoot), hostPathContext.additionalWorkspaceRoots)
    const directContext = pathContextFor(hostCtx, mainRoot, [extraRoot, hostHome, hostChild, installRoot, installChild])
    const contextFields = (value) => [value?.workspaceRoot, value?.hostDataRoot, value?.additionalWorkspaceRoots, value?.hostCapabilities?.installRoot?.path, value?.hostCapabilities?.installRoot?.access]
    check('G4 pathContextOf 合并额外根与三参 pathContextFor 同口径', [contextFields(mergedContext), contextFields(directContext)], [[mainRoot, hostHome, [extraRoot], installRoot, 'read'], [mainRoot, hostHome, [extraRoot], installRoot, 'read']])
    check('G4 pathContextOf 合并后只保留未重叠的 extraRoot', mergedContext?.additionalWorkspaceRoots, [extraRoot])
    const overlapLease = {
      data: { getState(key) { return key === 'environment' ? { meta: {}, value: { id: 'env-overlap' } } : undefined } },
      [Symbol.dispose]() {},
    }
    const parentRoot = dirname(mainRoot)
    const badRoot = join(extraSibling, '%PATH%')
    mkdirSync(badRoot)
    const candidates = [parentRoot, badRoot, extraRoot, hostHome, installRoot]
    const overlapHost = {
      get(key) {
        if (key === 'profileContext') return { home: hostHome, installAnchor: join(installRoot, 'package.json') }
        if (key === 'sessionQuery') return { observeSession: async () => overlapLease }
        if (key === 'workspaceRegistry') return { environments: new Map([['env-overlap', { resources: candidates.map((path) => ({ path })) }]]) }
        return undefined
      },
    }
    const overlapRawRoots = await additionalWorkspaceRootsOf(overlapHost, 'g4-exec-session', { cwd: mainRoot })
    const overlapExecRoots = await plugin.additionalWorkspaceRootsForExec(overlapHost, overlapExec)
    check('G4 ROOT-ISOLATION 物理查询保留混合候选，词法不合规项与重叠父根不误杀合法子根', [overlapRawRoots, overlapExecRoots], [candidates, [extraRoot]])
    const allowedReport = join(extraRoot, 'report.md')
    const deniedReport = join(extraSibling, 'report.md')
    for (const report of [allowedReport, deniedReport]) writeFileSync(report, '# 探查证据报告\n')
    const spec = g3FixtureCases[0][1].spec
    const source = spec.tasks[0].files[0].path
    mkdirSync(dirname(join(mainRoot, source)), { recursive: true })
    writeFileSync(join(mainRoot, source), 'fixture ' + source + '\n')
    const factory = createSaveToolFactories({ savePlanDir: '.extra-plan', atomicCommit: atomicCommitRaw, atomicReplace: atomicReplaceRaw,
      getPathContext: (cwd) => pathContextFor(overlapHost, cwd), getAdditionalWorkspaceRoots: (exec) => plugin.additionalWorkspaceRootsForExec(overlapHost, exec) })
    const plan = factory.defineSavePlan()
    const withReport = (path) => ({ spec: { ...spec, dispatchNote: spec.dispatchNote + '【探查者已核实】证据来源：' + String.fromCharCode(96) + path + String.fromCharCode(96) } })
    const saved = await plan.execute(withReport(allowedReport), overlapExec)
    checkTrue('G4 ROOT-ISOLATION 合法额外根的绝对报告可引用，成对工件仍写主 W',
      saved.paths.length === 2 && saved.paths.every((path) => dirname(path) === join(mainRoot, '.extra-plan') && existsSync(path)))
    const denied = await plan.execute(withReport(deniedReport), overlapExec).catch((error) => error)
    checkTrue('G4 ROOT-ISOLATION 被拒父根未授予其余目录的报告读取权限', denied instanceof Error && denied.message.includes('[path-policy:ROOT_ESCAPE]'))
  } finally {
    process.env.DSH_HOME = isolatedHomeBefore
  }

  // cwd='' 且无 profileContext/DSH_HOME 等 host facts：候选根虽可取到，pathContextFor 返回 null，helper 按 fail-closed 返回 [] 且不抛错。
  const noFactsHost = {
    get(key) {
      if (key === 'sessionQuery') return { observeSession: async () => ({ data: { getState(key) { return key === 'environment' ? { meta: {}, value: { id: 'env-nofacts' } } : undefined } }, [Symbol.dispose]() {} }) }
      if (key === 'workspaceRegistry') return { environments: new Map([['env-nofacts', { resources: [{ path: extraRoot }, { path: hostHome }, { path: installRoot }] }]]) }
      return undefined
    },
  }
  let noFactsRawRoots = null
  let noFactsExecRoots = null
  let noFactsError = null
  try {
    delete process.env.DSH_HOME
    noFactsRawRoots = await additionalWorkspaceRootsOf(noFactsHost, 'g4-exec-nofacts', { cwd: '' })
    noFactsExecRoots = await plugin.additionalWorkspaceRootsForExec(noFactsHost, { agent: { session: { header: { id: 'g4-exec-nofacts', cwd: '' } } } })
  } catch (error) {
    noFactsError = String(error?.message ?? error)
  } finally {
    process.env.DSH_HOME = isolatedHomeBefore
  }
  check('G4 exec 额外根 cwd 为空且无 host facts 时返回 [] 不抛错', [noFactsRawRoots?.length, noFactsError, noFactsExecRoots], [3, null, []])

  // 六、服务缺失/抛错：一律降级 [] 且不抛错；已取得租约仍在 finally 释放且只释放一次。
  const settle = async (run) => {
    try { return { threw: false, value: await run() } } catch (error) { return { threw: true, value: error } }
  }
  const degraded = (outcome) => outcome.threw === false && Array.isArray(outcome.value) && outcome.value.length === 0
  const registryOk = { environments: new Map([['env-visible', { resources: [{ path: extraRoot }] }]]) }
  const entryOk = { meta: {}, value: { id: 'env-visible' } }
  const degradedCases = [
    ['host 缺失', undefined],
    ['host.get 抛错', { get() { throw new Error('inject: host.get failed') } }],
    ['sessionQuery 服务缺失', { get(key) { return key === 'workspaceRegistry' ? registryOk : undefined } }],
    ['sessionQuery.observeSession 缺失', { get(key) { return key === 'sessionQuery' ? {} : key === 'workspaceRegistry' ? registryOk : undefined } }],
    ['observeSession 同步抛错', { get(key) { return key === 'sessionQuery' ? { observeSession() { throw new Error('inject: observe sync failed') } } : key === 'workspaceRegistry' ? registryOk : undefined } }],
    ['observeSession 异步拒绝', { get(key) { return key === 'sessionQuery' ? { observeSession: async () => { throw new Error('inject: observe rejected') } } : key === 'workspaceRegistry' ? registryOk : undefined } }],
    ['workspaceRegistry 服务缺失', { get(key) { return key === 'sessionQuery' ? { observeSession: async () => { throw new Error('inject: must not observe without registry') } } : undefined } }],
    ['workspaceRegistry.environments 缺失', { get(key) { return key === 'sessionQuery' ? { observeSession: async () => { throw new Error('inject: must not observe without environments') } } : key === 'workspaceRegistry' ? {} : undefined } }],
    ['observeSession 返回空租约', { get(key) { return key === 'sessionQuery' ? { observeSession: async () => null } : key === 'workspaceRegistry' ? registryOk : undefined } }],
  ]
  for (const [name, host] of degradedCases) {
    const outcome = await settle(() => additionalWorkspaceRootsOf(host, 'g4-session', { cwd: mainRoot }))
    checkTrue('G4 降级 ' + name + '：返回 [] 且不抛错', degraded(outcome))
  }
  const leaseFailure = async (name, getState, registry) => {
    const counts = { observed: 0, symbols: 0, disposals: 0 }
    const lease = {
      data: { getState },
      [Symbol.dispose]() { counts.symbols += 1 },
      dispose() { counts.disposals += 1 },
    }
    const host = {
      get(key) {
        if (key === 'sessionQuery') return { observeSession: async () => { counts.observed += 1; return lease } }
        if (key === 'workspaceRegistry') return registry
        return undefined
      },
    }
    const outcome = await settle(() => additionalWorkspaceRootsOf(host, 'g4-session', { cwd: mainRoot }))
    checkTrue('G4 降级 ' + name + '：返回 []、不抛错且租约释放恰一次', degraded(outcome) && counts.observed === 1 && counts.symbols === 1 && counts.disposals === 0)
  }
  await leaseFailure('投影 getState 抛错', () => { throw new Error('inject: getState failed') }, registryOk)
  let failedProjectionRegistryReads = 0
  await leaseFailure('环境投影 meta.error=true', () => ({ meta: { error: true }, value: { id: 'env-visible' }, error: new Error('inject: projection degraded') }),
    { environments: { get() { failedProjectionRegistryReads += 1; return registryOk.environments.get('env-visible') } } })
  check('G4 失败投影不查询注册表', failedProjectionRegistryReads, 0)
  await leaseFailure('environments.get 抛错', () => entryOk, { environments: { get() { throw new Error('inject: environments.get failed') } } })
  await leaseFailure('环境 id 缺失', () => ({ meta: {}, value: { id: '' } }), registryOk)
}
function atomicCommit(dir, base, files, fsOps, policyOptions = {}) { return atomicCommitRaw(dir, base, files, fsOps, { ...policyOptions, pathContext: pathContextForDir(dir), purpose: policyOptions.purpose || 'save-artifacts' }) }

let pass = 0
let fail = 0
let skip = 0
const output = createOutput({ argv: process.argv.slice(2) })
checkTrue('T1 save-contract 提供 saveArtifactBase', typeof saveContractNamespace.saveArtifactBase === 'function')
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
function checkBounded(name, got, expected, brief = summarizeValue) { const okResult = JSON.stringify(got) === JSON.stringify(expected); if (okResult) { pass += 1 } else { fail += 1 }; output.assertion(okResult, name, brief(expected), brief(got)); return okResult }
const g3BriefText = (value) => summarizeValue(value, { maxString: 80 })
const textListBrief = (values) => (Array.isArray(values) ? values.map(g3BriefText) : g3BriefText(values))
const renderedBrief = (value) => value !== null && typeof value === 'object' ? { planText: g3BriefText(value.planText), checklistText: g3BriefText(value.checklistText), failures: summarizeValue(value.failures) } : g3BriefText(value)

// ── 事件构造（同 step-00-全流程回归.mjs 真实形状） ─────────────────────
const DESC = { type: 'subagent/descriptor', data: { mode: 'continuable' } }
const um = () => ({ type: 'user/message', data: { source: { kind: 'user' } } })
const umk = (kind) => ({ type: 'user/message', data: { source: { kind } } })
const call = (name, cid, argumentsStr = '{}') => ({ type: 'tool/call', data: { name, callId: cid, arguments: argumentsStr } })
const ok = (cid, text) => ({ type: 'tool/result', data: { message: { toolCallId: cid, isError: false, content: [{ type: 'text', text }] } } })
// 闸门词一律从 gateRuntime.words 派生（单一来源，不复制作者文本）
const W = gateRuntime.words
// 闸门驱动：调用参数只携带 gate 分支，结果文本是插件返回的整体 JSON（形状同 lib/extra-plan-gate-tool.js）。
const GATE_TOOL = 'extra_plan_gate'
const gateCall = (gate, cid) => call(GATE_TOOL, cid, JSON.stringify({ gate }))
const gateOk = (cid, value) => ok(cid, JSON.stringify(value))
const gateRoute = (cid, route, routeLabel) => [gateCall('route', cid), gateOk(cid, { gate: 'route', route, routeLabel, purpose: null, note: '', noteLabel: '其他说明', outcome: 'answered' })]
const gateRouteSkipped = (cid) => [gateCall('route', cid), gateOk(cid, { gate: 'route', route: 'none', routeLabel: '', purpose: null, note: '', noteLabel: '其他说明', outcome: 'skipped' })]
const gateRouteChannelError = (cid) => [gateCall('route', cid), gateOk(cid, { gate: 'route', route: null, routeLabel: null, purpose: null, note: '', noteLabel: '其他说明', outcome: 'channel-error', error: { code: 'NO_PROVIDER' } })]
const gatePurpose = (cid, purpose, purposeLabel) => [gateCall('purpose', cid), gateOk(cid, { gate: 'purpose', purpose, purposeLabel, outcome: 'answered' })]
const gateClarify = (cid) => [gateCall('clarify', cid), gateOk(cid, { gate: 'clarify', answers: [{ id: 'q1', selected: ['方案A'] }], outcome: 'answered' })]
const gateClarifyCancelled = (cid) => [gateCall('clarify', cid), gateOk(cid, { gate: 'clarify', answers: [], outcome: 'cancelled' })]
const gateClarifyChannelError = (cid) => [gateCall('clarify', cid), gateOk(cid, { gate: 'clarify', answers: [], outcome: 'channel-error', error: { code: 'NO_PROVIDER' } })]

// ── mock ctx harness（ctx.get 按 name==='tools' 返回注册表） ─────────────
function makeSession(header, initialEvents = []) {
  const events = Array.isArray(initialEvents) ? initialEvents.slice() : []
  const session = {
    header,
    mode: undefined,
    snapshotEvents: () => events,
    append: (type, data) => {
      events.push({ type, data })
      if (type === 'sandbox/mode' && data !== null && typeof data === 'object') session.mode = data.mode
    },
  }
  return session
}
// 0.3.0 inherited 通路：四个定义只在 apply 期各进自建 subset 一次，之后每个 agent 只 set 名字集。
// 宿主 tools 服务是单例：include 收编的 subset 在五个角色的 registry 间共享（每次 apply 恰一条）。
const included = []
function makeToolsRegistry(baseNames) {
  const baseNameList = Array.isArray(baseNames) ? baseNames.slice() : []
  // include：收编自建 subset 并返回幂等 disposer（与宿主 tools.include 的返回口径一致）。
  const include = (registry) => {
    included.push(registry)
    let live = true
    return () => {
      if (!live) return
      live = false
      const index = included.indexOf(registry)
      if (index >= 0) included.splice(index, 1)
    }
  }
  // 取数面：scope 缺省给全量定义，带 scope 只给该 agent 名字集内的定义（subset 语义原样透传）。
  const scopedDefinitions = (scope) => {
    const list = []
    for (const subset of included) {
      if (subset === null || typeof subset !== 'object' || typeof subset.getAll !== 'function') continue
      const definitions = scope === undefined || scope === null ? subset.getAll() : subset.getAll(scope)
      if (!Array.isArray(definitions)) continue
      for (const definition of definitions) list.push(definition)
    }
    return list
  }
  return {
    include,
    // 宿主原型方法 names(scope) → { restrictable, known }：本夹具不 arm restrict 通路，两份名字集按空集给出。
    names: () => ({ restrictable: new Set(), known: new Set() }),
    // 0.3.0 取数面：宿主经 registrations.getAll(scope) 取 restriction 之后的定义列表（生产已不再调 schemas）。
    registrations: { getAll: (scope) => baseNameList.map((name) => ({ name })).concat(scopedDefinitions(scope).map((definition) => ({ name: definition.name }))) },
  }
}
function makeAgentContext(toolsRegistry) {
  return { get: (name) => (name === 'tools' ? toolsRegistry : undefined) }
}
function makeAgent(header, events, toolsRegistry, options = {}) {
  return { session: makeSession(header, events), options, ctx: makeAgentContext(toolsRegistry) }
}
function modeOf(session) {
  return session !== null && typeof session === 'object' ? session.mode : undefined
}
function makeHarness(config, toolsMock) {
  const listeners = {}
  const variables = []
  const sandboxPolicy = { defaultMode: 'workspace-write', overrideOf: (session) => modeOf(session) }
  const ctx = {
    systemPrompt: systemPromptMock(variables),
    get: (name) => (name === 'tools' ? toolsMock : name === 'sandboxPolicy' ? sandboxPolicy : name === 'profileContext' ? { home: isolatedDshHome, installAnchor: CLUE_INSTALL_ANCHOR } : name === 'dshHomePath' ? (...parts) => join(isolatedDshHome, ...parts.map((part) => String(part))) : undefined),
    on: (name, fn) => {
      if (listeners[name] === undefined) listeners[name] = []
      listeners[name].push(fn)
    },
    effect: (fn) => fn(),
    provide: (name, value) => {
      ctx[name] = value
    },
  }
  plugin.apply(ctx, withGateWords(config))
  listeners.variables = variables
  return listeners
}
const mainRegistry = makeToolsRegistry(['read', 'glob', 'grep', 'write', 'edit'])
const plannerRegistry = makeToolsRegistry(['read', 'glob', 'grep'])
const proberRegistry = makeToolsRegistry(['read', 'glob', 'grep'])
const executorRegistry = makeToolsRegistry(['read', 'glob', 'grep', 'write', 'edit'])
const reviewerRegistry = makeToolsRegistry(['read', 'glob', 'grep'])
const toolsMock = mainRegistry
const agentCtx = makeAgentContext(mainRegistry)
const plannerCtx = makeAgentContext(plannerRegistry)
const harness = makeHarness({ anchoredBootstrap: false }, toolsMock)

// apply 期收编的唯一 subset：冒烟夹具经它按 agent 名字集取真实定义。
const toolSubset = included[0]
const mainAgent = makeAgent({ id: 'main-1', cwd: 'C:/work' }, [call('read', 'main-a1')], mainRegistry)
const plannerAgent = makeAgent({ id: 'planner-1', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', agentPreset: 'extra-plan-planner', cwd: 'C:/work' }, [DESC, call('read', 'planner-a1')], plannerRegistry, { model: 'deepseek-v4-pro' })
const proberAgent = makeAgent({ id: 'prober-1', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', agentPreset: 'extra-plan-prober', cwd: 'C:/work' }, [DESC, call('read', 'prober-a1')], proberRegistry)
const executorAgent = makeAgent({ id: 'exec-1', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', agentPreset: 'extra-plan-executor', cwd: 'C:/work' }, [DESC, call('read', 'executor-a1')], executorRegistry)
const reviewerAgent = makeAgent({ id: 'reviewer-1', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', agentPreset: 'extra-plan-reviewer', cwd: 'C:/work' }, [DESC, call('read', 'reviewer-a1')], reviewerRegistry)

// 当前宿主注册钩子是 agent/created（serial，载荷 { agent, source }）；
// 它负责 session-start 阶段的 save_plan/save_probe 注册。
function fireAgentCreated(listeners, agent) {
  const entry = listeners['agent/created']
  if (entry === undefined || entry.length === 0) throw new Error('agent/created 监听器未注册')
  for (const fn of entry) fn({ agent, source: 'startup' })
}
// T3 前置修复：pre-step 是宿主 waterfall——必须逐个 await 全部监听器，
// 否则只取 [0] 只命中创造目录投影处理器，注册处理器（排在其后）永不执行。
async function firePreStep(listeners, agent, defaultDecision) {
  const entry = listeners['agent/pre-step']
  if (entry === undefined || entry.length === 0) throw new Error('pre-step 监听器未注册')
  const fallback = defaultDecision !== undefined && defaultDecision !== null ? defaultDecision : { kind: 'enter', messages: [] }
  const chain = (i) => {
    if (i >= entry.length) return Promise.resolve(fallback)
    return Promise.resolve(entry[i]({ agent }, () => chain(i + 1)))
  }
  return chain(0)
}
function preExecute(listeners, agent, name, argumentsObj) {
  const entry = listeners['tools/pre-execute']
  if (entry === undefined || entry.length === 0) throw new Error('pre-execute 监听器未注册')
  const result = entry[0]({ agent, name, arguments: argumentsObj }, () => ({ kind: 'allow' }))
  if (result === null || result === undefined || typeof result !== 'object') throw new Error(`pre-execute 返回值非法（${name}）：${String(result)}`)
  return result
}

// ── ① 注册层断言（[任务3]） ─────────────────────────────────────────────
// 0.3.0：四个定义在 apply 期各进 subset 一次；断言改读 subset 按 agent 名字集（registrations.getAll(scope)）。
fireAgentCreated(harness, mainAgent)
await firePreStep(harness, mainAgent)
await firePreStep(harness, mainAgent) // 幂等：重复触发不重复 set 名字集
check('S1 主会话注册恰一条 save_probe（幂等）', toolSubset.getAll(mainAgent).filter((t) => t.name === 'save_probe').length, 1)
check('S2 主会话注册恰一条 save_plan（受限规划工件；放行不再按路由判定）', toolSubset.getAll(mainAgent).filter((t) => t.name === 'save_plan').length, 1)
checkTrue('S1 主会话无角色 sandbox mode', modeOf(mainAgent.session) === undefined)

fireAgentCreated(harness, plannerAgent)
await firePreStep(harness, plannerAgent)
await firePreStep(harness, plannerAgent) // 幂等：重复触发不重复 set 名字集
check('S3 planner 仅注册恰一条 save_plan', toolSubset.getAll(plannerAgent).filter((t) => t.name === 'save_plan').length, 1)
check('S4 planner 不注册 save_probe', toolSubset.getAll(plannerAgent).filter((t) => t.name === 'save_probe').length, 0)
check('S4 planner 固定宿主 mode', modeOf(plannerAgent.session), 'read-only')

fireAgentCreated(harness, proberAgent)
await firePreStep(harness, proberAgent)
await firePreStep(harness, proberAgent) // 幂等：重复触发不重复 set 名字集
check('S5 认领 prober 仅注册恰一条 save_probe', toolSubset.getAll(proberAgent).filter((t) => t.name === 'save_probe').length, 1)
check('S5 认领 prober 不注册 save_plan', toolSubset.getAll(proberAgent).filter((t) => t.name === 'save_plan').length, 0)
check('S5 prober 固定宿主 mode', modeOf(proberAgent.session), 'read-only')
check('S5 prober 只读 schemas', proberRegistry.registrations.getAll(proberAgent).map((tool) => tool.name), ['read', 'glob', 'grep', 'save_probe'])

fireAgentCreated(harness, executorAgent)
await firePreStep(harness, executorAgent)
await firePreStep(harness, executorAgent) // 幂等：重复触发不重复 set 名字集
check('S6 executor 不注册 save 工具', toolSubset.getAll(executorAgent).length, 0)
check('S6 executor 固定宿主 mode', modeOf(executorAgent.session), 'workspace-write')

fireAgentCreated(harness, reviewerAgent)
await firePreStep(harness, reviewerAgent)
await firePreStep(harness, reviewerAgent) // 幂等：重复触发不重复 set 名字集
check('S7 reviewer 不注册 save 工具', toolSubset.getAll(reviewerAgent).length, 0)
check('S7 reviewer 固定宿主 mode', modeOf(reviewerAgent.session), 'workspace-write')
checkTrue('S7 各角色 registry 独立', new Set([mainRegistry, plannerRegistry, proberRegistry, executorRegistry, reviewerRegistry]).size === 5)

// ── ② pre-execute save_probe 闸门矩阵（[任务4.2]，主会话；extra_plan_gate 驱动） ──
// 取消与通道故障的事件流只差最后一对事件：cancelled 清空状态（→ deny），channel-error 保留状态（→ allow）。
const planReadyEvents = [um(), ...gateRoute('a1', 'plan', W.routePlan), ...gatePurpose('a2', 'refine', W.purposeRefine), ...gateClarify('a3')]
const cancelAfterReadyEvents = planReadyEvents.concat(gateClarifyCancelled('a4'))
const channelErrorAfterReadyEvents = planReadyEvents.concat(gateClarifyChannelError('a4'))
const GATE_MATRIX = [
  ['S6g route=none → deny', [um()], 'deny'],
  ['S7g route=plan 未澄清 → deny', [um(), ...gateRoute('a1', 'plan', W.routePlan)], 'deny'],
  ['S8g 取消后状态清空:route=none·目的归零·未澄清 → deny', cancelAfterReadyEvents, 'deny'],
  ['S8bg route=plan 已澄清且目的已定 → allow', planReadyEvents, 'allow'],
  ['S8hg channel-error 不改动既有状态 → allow（与取消清空区分）', channelErrorAfterReadyEvents, 'allow'],
  ['S9g route=main → deny（save_probe 仅规划态放行）', [um(), ...gateRoute('a1', 'main', W.routeMain)], 'deny'],
]
for (const [name, events, expected] of GATE_MATRIX) {
  const agent = { session: { header: { id: 'main-1', cwd: 'C:/work' }, snapshotEvents: () => events }, options: {}, ctx: agentCtx }
  const r = preExecute(harness, agent, 'save_probe', {})
  if (expected === 'deny') {
    checkTrue(`${name}`, r.kind === 'deny')
  } else {
    checkTrue(`${name}`, r.kind === 'allow')
  }
}
const cancelledState = deriveFlowState(cancelAfterReadyEvents, gateRuntime)
check('S8g 取消后状态清空：route 回 none·purpose 归零·clarified 复位', cancelledState, { route: 'none', clarified: false, purpose: 'none' })
const channelErrorState = deriveFlowState(channelErrorAfterReadyEvents, gateRuntime)
check('S8hg channel-error 不改动既有状态：route/purpose/clarified 保持', channelErrorState, { route: 'plan', clarified: true, purpose: 'refine' })

// S8cg：独立事件流（route→clarify、目的未定）的 save_probe 拒绝文案（第四锚点教学式文案，机械层放行前置）
const s8Agent = { session: { header: { id: 'main-1', cwd: 'C:/work' }, snapshotEvents: () => [um(), ...gateRoute('a1', 'plan', W.routePlan), ...gateClarify('a2')] }, options: {}, ctx: agentCtx }
const s8r = preExecute(harness, s8Agent, 'save_probe', {})
checkTrue('S8cg 目的未定 save_probe 拒绝文案含「规划目的尚未确认」与「须先调用 extra_plan_gate 并传入 gate = purpose」', s8r.kind === 'deny' && String(s8r.reason).includes('规划目的尚未确认') && String(s8r.reason).includes('extra_plan_gate 并传入 gate = purpose'))

let r
// 完整阶段（route=plan→目的→澄清→executor 路线）后重选 route=plan 必须清掉旧目的/澄清；按 route→purpose→clarify 才恢复下游放行。
const completePlanEvents = [um(), ...gateRoute('r1', 'plan', W.routePlan), ...gatePurpose('r2', 'refine', W.purposeRefine), ...gateClarify('r3'), ...gateRoute('r4', 'executor', W.routeExecutor)]
const reselectPlanEvents = completePlanEvents.concat(gateRoute('r5', 'plan', W.routePlan))
const reselectPlanAgent = { session: { header: { id: 'main-1', cwd: 'C:/work' }, snapshotEvents: () => reselectPlanEvents }, options: {}, ctx: agentCtx }
r = preExecute(harness, reselectPlanAgent, 'save_probe', {})
checkTrue('S8dg 完整阶段后重选 plan 的 save_probe → deny 且含「规划目的尚未确认」', r.kind === 'deny' && String(r.reason).includes('规划目的尚未确认'))
r = preExecute(harness, reselectPlanAgent, 'subagent_plan', {})
checkTrue('S8eg 完整阶段后重选 plan 的 subagent_plan → deny 且含「规划目的尚未确认」', r.kind === 'deny' && String(r.reason).includes('规划目的尚未确认'))
const reselectPlanReadyEvents = reselectPlanEvents.concat(gatePurpose('r6', 'redo', W.purposeRedo), gateClarify('r7'))
const reselectPlanReadyAgent = { session: { header: { id: 'main-1', cwd: 'C:/work' }, snapshotEvents: () => reselectPlanReadyEvents }, options: {}, ctx: agentCtx }
r = preExecute(harness, reselectPlanReadyAgent, 'save_probe', {})
checkTrue('S8fg 重选 plan 后目的→澄清完成的 save_probe → allow', r.kind === 'allow')
r = preExecute(harness, reselectPlanReadyAgent, 'subagent_plan', {})
checkTrue('S8gg 重选 plan 后目的→澄清完成的 subagent_plan → allow', r.kind === 'allow')

// ── ②b pre-execute save_plan 路由矩阵（D8-B，主会话：任意路由态放行） ───────
// 与上表同矩阵：main / none / plan 未澄清（目的未定）/ executor / route 闸门 skipped / 通道故障 → 全部 allow
// （save_plan 不受路由态限制：mainGateReason 无显式分支，由兜底 return null 放行；内容闸门见 ④ 执行层冒烟，与规划子代理同一实现）。
// 口径：cancelled 清空状态（S8g 已断言），skipped 与 channel-error 不改动既有状态（S33/S34 与 S8hg 断言）。
const ROUTE_GATE_ARGS = { plan: '路由闸门样例方案', checklist: '路由闸门样例验收' }
const SAVE_PLAN_STATES = [
  ['S28 主会话 route=main → save_plan allow', [um(), ...gateRoute('a1', 'main', W.routeMain)]],
  ['S29 主会话 route=none → save_plan allow（受限工件）', [um()]],
  ['S30 主会话 route=plan 未澄清 → save_plan allow（路由态不再拦截）', [um(), ...gateRoute('a1', 'plan', W.routePlan)]],
  ['S31 主会话 route=plan 未澄清（目的未定）→ save_plan allow（路由态不再拦截）', [um(), ...gateRoute('a1', 'plan', W.routePlan), ...gateClarify('a2')]],
  ['S32 主会话 route=executor → save_plan allow（路由态不再拦截）', [um(), ...gateRoute('a1', 'executor', W.routeExecutor)]],
]
for (const [name, events] of SAVE_PLAN_STATES) {
  const agent = { session: { header: { id: 'main-1', cwd: 'C:/work' }, snapshotEvents: () => events }, options: {}, ctx: agentCtx }
  checkTrue(name, preExecute(harness, agent, 'save_plan', ROUTE_GATE_ARGS).kind === 'allow')
}
const routeSkippedAfterReadyEvents = planReadyEvents.concat(gateRouteSkipped('a4'))
const routeChannelErrorAfterReadyEvents = planReadyEvents.concat(gateRouteChannelError('a4'))
for (const [name, events] of [
  ['S33 route 闸门 skipped（未作答）不改动既有状态：route/purpose/clarified 保持', routeSkippedAfterReadyEvents],
  ['S34 route 闸门通道故障不改动既有状态：route/purpose/clarified 保持', routeChannelErrorAfterReadyEvents],
]) {
  const agent = { session: { header: { id: 'main-1', cwd: 'C:/work' }, snapshotEvents: () => events }, options: {}, ctx: agentCtx }
  checkTrue(name + '（save_plan allow）', preExecute(harness, agent, 'save_plan', ROUTE_GATE_ARGS).kind === 'allow')
  check(name + '（deriveFlowState）', deriveFlowState(events, gateRuntime), { route: 'plan', clarified: true, purpose: 'refine' })
}

// ── ③ planner 预算回归 ───────────────────
const plannerEvents = [DESC, umk('user')]
for (let i = 0; i < DEFAULT_EXPLORE_BUDGET; i += 1) {
  plannerEvents.push(call('read', `r${i}`))
  plannerEvents.push(ok(`r${i}`, 'ok'))
}
const exhaustedPlanner = { session: makeSession({ id: 'planner-1', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', agentPreset: 'extra-plan-planner', cwd: 'C:/work' }, plannerEvents), options: { model: 'deepseek-v4-pro' }, ctx: plannerCtx }
r = preExecute(harness, exhaustedPlanner, 'read', { file_path: 'C:/work/.extra-plan/线索-x-20260816090000.md' })
checkTrue('S11 预算耗尽后 read 线索文件 → deny（read 线索计入预算，v1 口径）', r.kind === 'deny' && String(r.reason).includes('探查预算已耗尽'))
r = preExecute(harness, exhaustedPlanner, 'save_plan', ROUTE_GATE_ARGS)
checkTrue('S12 预算耗尽后 save_plan → allow（跳过名单为 FREE_TOOLS 两项）', r.kind === 'allow')
// M2：预算耗尽白名单（FREE_TOOLS = save_plan + edit_plan_draft）新成员行为取证——
// 直呼放行 / run_code 单成员组放行 / 含非白名单成员的成员组拒绝；文案断言按 gate-decisions
// 的动态拼接口径派生（白名单列表取自 FREE_TOOLS 本身，不写死 save_plan 单项）。
const budgetFreeWhitelist = '预算耗尽后 run_code 仅可调用 ' + [...FREE_TOOLS].join('/') + '，其他工具均不放行'
const s12aDirect = preExecute(harness, exhaustedPlanner, 'edit_plan_draft', { path: '.extra-plan/draft/方案-x.md_mid', edit: '补充一行' })
checkTrue('S12a 预算耗尽后直呼 edit_plan_draft → allow（FREE_TOOLS 新成员不受预算拦截）', s12aDirect.kind === 'allow')
const s12bGroup = preExecute(harness, exhaustedPlanner, 'run_code', { code: "await tools.edit_plan_draft({ path: '.extra-plan/draft/方案-x.md_mid', edit: '补充一行' })" })
checkTrue('S12b 预算耗尽后 run_code 成员组仅含 edit_plan_draft → allow（成员组全为 FREE_TOOLS）', s12bGroup.kind === 'allow')
const s12cMixed = preExecute(harness, exhaustedPlanner, 'run_code', { code: "await tools.edit_plan_draft({ path: '.extra-plan/draft/方案-x.md_mid', edit: '补充一行' })\nawait tools.glob({ pattern: '*.md' })" })
checkTrue('S12c 预算耗尽后 run_code 成员组含非 FREE_TOOLS 工具 → deny 且拒绝文案为动态拼接白名单', s12cMixed.kind === 'deny' && String(s12cMixed.reason).includes(budgetFreeWhitelist) && String(s12cMixed.reason).includes('run_code 拆解预审未通过'))
// 11 次成功配对后第 12 次 read（线索文件）不拒绝——12 ≤ DEFAULT_EXPLORE_BUDGET（默认）未超预算
const plannerEvents11 = [DESC, umk('user')]
for (let i = 0; i < 11; i += 1) {
  plannerEvents11.push(call('read', `q${i}`))
  plannerEvents11.push(ok(`q${i}`, 'ok'))
}
const planner11 = { session: makeSession({ id: 'planner-1', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', agentPreset: 'extra-plan-planner', cwd: 'C:/work' }, plannerEvents11), options: { model: 'deepseek-v4-pro' }, ctx: plannerCtx }
r = preExecute(harness, planner11, 'read', { file_path: 'C:/work/.extra-plan/线索-x-20260816090000.md' })
checkTrue('S13 第 12 次 read（线索文件）→ allow（11 配对 + 本次 = 12 ≤ DEFAULT_EXPLORE_BUDGET 未超预算）', r.kind === 'allow')
const plannerEventsWithTransfer = [...plannerEvents, umk('agent-message')]
const transferredPlanner = { session: makeSession({ id: 'planner-1', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', agentPreset: 'extra-plan-planner', cwd: 'C:/work' }, plannerEventsWithTransfer), options: { model: 'deepseek-v4-pro' }, ctx: plannerCtx }
r = preExecute(harness, transferredPlanner, 'read', { file_path: 'C:/work/.extra-plan/线索-x-20260816090000.md' })
checkTrue('S14 预算耗尽后收到 agent-message 转达 → 预算重置 read allow', r.kind === 'allow')

// ── ④ 执行层冒烟（真实落盘：单次双写/单写 + 失败主动重试，[任务1]） ──
// 0.3.0：四个定义只在 apply 期各进 subset 一次，冒烟夹具按 agent 名字集从 subset 取真实定义对象。
const smokeMain = makeAgent({ id: 'smoke-main', cwd: 'C:/work' }, [call('read', 'smoke-m1')], mainRegistry)
const smokePlanner = makeAgent({ id: 'smoke-planner', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', agentPreset: 'extra-plan-planner', cwd: 'C:/work' }, [DESC, call('read', 'smoke-p1')], plannerRegistry, { model: 'deepseek-v4-pro' })
const smokeProber = makeAgent({ id: 'smoke-prober', origin: 'subagent', delegationDepth: 1, parentSession: 'parent-1', agentPreset: 'extra-plan-prober', cwd: 'C:/work' }, [DESC, call('read', 'smoke-q1')], proberRegistry)
fireAgentCreated(harness, smokeMain)
const smokeMainPlanDef = toolSubset.get('save_plan', smokeMain)
fireAgentCreated(harness, smokeProber)
const saveProbeDef = toolSubset.get('save_probe', smokeProber)
fireAgentCreated(harness, smokePlanner)
const savePlanDef = toolSubset.get('save_plan', smokePlanner)
const smokePlannerPlanDef = savePlanDef
const g3TmpRoot = makeWTemp('extra-plan-g3-fixture')
const work = join(g3TmpRoot, 'work')
mkdirSync(join(work, 'fixtures'), { recursive: true })
writeFileSync(join(work, 'a.txt'), 'hello', 'utf8')
const g3FixtureFiles = new Set()
function g3EnsureSource(relativePath, text) {
  if (g3FixtureFiles.has(relativePath)) return
  writeFileSync(join(work, relativePath), text || ('fixture ' + relativePath + '\n'), 'utf8')
  g3FixtureFiles.add(relativePath)
}
const execFake = (cwd) => ({ agent: { session: { header: { cwd, id: 'g3-exec-1' } } } })

async function runG5EvidenceCases() {
const proofHeading = saveContractNamespace.PROBE_EVIDENCE_TITLE
for (const [label, text, want] of [
  ['短标题', '# ' + proofHeading, true],
  ['BOM与CRLF、括注', '\uFEFF\r\n# ' + proofHeading + '（夹具）\r\n', true],
  ['正文术语不改变线索类型', '# 探查线索\n后续需查阅' + proofHeading + '。\n', false],
  ['后续标题不改变卷首类型', '# 探查线索\n# ' + proofHeading + '\n', false],
  ['普通正文不是标题', proofHeading + '\n', false],
  ['长且未完整读取的标题', '# ' + proofHeading + '（' + 'x'.repeat(4100) + '）\n', false],
]) check('G5 只分类文首标题·' + label, isProbeEvidenceReport(Buffer.from(text, 'utf8')), want)
const proofLine = Buffer.from('# ' + proofHeading, 'utf8')
const exactWindow = Buffer.concat([Buffer.alloc(4096 - proofLine.length - 1, 0x20), Buffer.from('\n'), proofLine])
const headContext = pathContextForDir(work)
const headState = { cache: new Map() }
function headEvidenceError(path) {
  try {
    verifyProbeEvidenceRef(path, headState, headContext)
    return ''
  } catch (error) { return String(error.message) }
}
for (const [name, body, valid] of [
  ['short', proofLine, true],
  ['bom', Buffer.from('\uFEFF\r\n# ' + proofHeading + '（夹具）\r\n', 'utf8'), true],
  ['exact-eof', exactWindow, true],
  ['cut-heading', Buffer.concat([exactWindow, Buffer.from('x')]), false],
  ['long-body', Buffer.concat([proofLine, Buffer.from('\n'), Buffer.alloc(64 * 1024, 0x61)]), true],
  ['late-title', Buffer.concat([Buffer.alloc(4096, 0x20), Buffer.from('\n'), proofLine]), false],
]) {
  const path = 'evidence-head-' + name + '.md'
  writeFileSync(join(work, path), body)
  const message = headEvidenceError(path)
  checkTrue('G5 有界证据读取·' + name, valid ? message === '' : message.startsWith('save_plan: 【探查者已核实】证据文件缺「' + proofHeading + '」标题：'))
}
const cachedProofPath = 'evidence-head-long-body.md'
checkTrue('G5 证据头复用且不污染完整源缓存', headEvidenceError(cachedProofPath) === '' && headState.cache.size === 0)
unlinkSync(join(work, cachedProofPath))
checkTrue('G5 已缓存证据仍要核实路径与存在性', headEvidenceError(cachedProofPath).startsWith('save_plan: 【探查者已核实】证据文件不存在：'))
// 证据引用仍限工作区：工作区之外的证据报告即使带正确标题也必须按 ROOT_ESCAPE 拒绝。
const outsideEvidenceReport = join(g3TmpRoot, 'outside-evidence-report.md')
writeFileSync(outsideEvidenceReport, '# ' + proofHeading + '\n', 'utf8')
const outsideEvidenceMessage = headEvidenceError(outsideEvidenceReport)
checkTrue('G5 工作区外证据报告仍限工作区并报 ROOT_ESCAPE', outsideEvidenceMessage.includes('[path-policy:ROOT_ESCAPE]'))
// G5 任务11：旧「证据：」与推荐「证据来源：」均实际走 save_plan 校验；
// 缺失推荐证据必须在 atomicCommit 前拒绝，不能以存在性字符串断言替代实现调用。
const evidenceBase = g3FixtureCases[0][1]
// 证据标记注入 spec 的派遣说明（渲染为单行字段值），正文仍由渲染器给出，不手写正文。
const evidenceMarkerText = '本夹具声明实际任务、文件、依赖与执行组，完成后按原文冻结并验收'
const withEvidenceSpec = (suffix) => { const spec = JSON.parse(JSON.stringify(evidenceBase.spec)); spec.dispatchNote = evidenceMarkerText + suffix; return spec }
const missingEvidenceSpec = withEvidenceSpec('【探查者已核实】·证据来源：missing-report.md')
const missingEvidencePair = g3SpecRender(missingEvidenceSpec)
const legalEvidenceA = join(work, 'evidence-old.md')
const legalEvidenceB = join(work, 'evidence-recommended.md')
writeFileSync(legalEvidenceA, '# 探查证据报告（旧格式）\n', 'utf8')
writeFileSync(legalEvidenceB, '# 探查证据报告（推荐格式）\n', 'utf8')
const legalEvidenceSpec = withEvidenceSpec('【探查者已核实】·证据：evidence-old.md 与【探查者已核实】·证据来源：evidence-recommended.md')
const legalEvidencePair = g3SpecRender(legalEvidenceSpec)
check('G5 旧/推荐证据关键词均被真实提取', saveContractNamespace.extractProbeEvidenceRefs(legalEvidencePair.plan), ['evidence-old.md', 'evidence-recommended.md'])
const evidenceCalls = []
const evidenceReplaceCalls = []
const evidenceFactory = createSaveToolFactories({ savePlanDir: '.extra-plan', atomicCommit: (...args) => evidenceCalls.push(args), atomicReplace: (...args) => evidenceReplaceCalls.push(args), getPathContext: () => pathContextForDir(work) })
let missingEvidenceError = ''
try { await evidenceFactory.defineSavePlan().execute({ spec: missingEvidenceSpec, taskName: 'missing-evidence' }, execFake(work)) } catch (error) { missingEvidenceError = String(error.message) }
checkTrue('G5 缺失推荐证据在提交前失败且 atomicCommit=0、草稿写入恰1次', missingEvidencePair.diagnostics.length === 0 && missingEvidenceError.includes('证据文件不存在') && evidenceCalls.length === 0 && evidenceReplaceCalls.length === 1)
let legalEvidenceError = ''
try { await evidenceFactory.defineSavePlan().execute({ spec: legalEvidenceSpec, taskName: 'legal-evidence' }, execFake(work)) } catch (error) { legalEvidenceError = String(error.message) }
checkTrue('G5 旧/推荐合法证据报告均可提交', legalEvidencePair.diagnostics.length === 0 && legalEvidenceError === '' && evidenceCalls.length === 1 && evidenceCalls[0][2].length === 2 && g3PromotedTextOf(evidenceCalls[0][2][0].content) === legalEvidencePair.plan)

const spacedDir = 'evidence reports'
const probeFactory = createSaveToolFactories({ savePlanDir: spacedDir, atomicCommit: atomicCommitRaw, atomicReplace: atomicReplaceRaw, getPathContext: () => pathContextForDir(work) })
const probeTool = probeFactory.defineSaveProbe()
const spacedArgs = { fileMap: [], focusAreas: [], exclusions: [], background: [], evidence: [{ path: 'a.txt', line: 'L1', value: 'hello' }] }
const saved = await probeTool.execute(spacedArgs, execFake(work))
const provided = probeTool.output.render(spacedArgs, saved)
const copied = provided[0].text.split('\n- ').at(-1)
const tick = String.fromCharCode(96)
checkTrue('G5 save_probe 结构化原路径不包装、预览包装且真实文件存在', Object.keys(saved).join('|') === 'path' && saved.path.includes(spacedDir) && existsSync(saved.path)
  && provided.length === 1 && provided[0].type === 'text' && copied === tick + saved.path + tick)
const declared = (ref) => withEvidenceSpec('\n【探查者已核实】证据来源：' + ref)
const saveTool = evidenceFactory.defineSavePlan()
let copiedError = ''
try { await saveTool.execute({ spec: declared(copied) }, execFake(work)) } catch (error) { copiedError = String(error.message) }
checkTrue('G5 复制 save_probe 预览的含空格原路径即可提交方案和验收', copiedError === '' && evidenceCalls.length === 2 && evidenceCalls.at(-1)[2].length === 2)
const notReport = join(work, spacedDir, 'clue only.md')
writeFileSync(notReport, '# 探查线索\n', 'utf8')
for (const [candidate, expected] of [
  [join(work, spacedDir, 'missing report.md'), '证据文件不存在'],
  [notReport, '缺「探查证据报告」标题'],
  [join(work, spacedDir), '证据文件无法读取'],
]) {
  const before = [evidenceCalls.length, evidenceReplaceCalls.length]
  let errorMessage = ''
  try { await saveTool.execute({ spec: declared(tick + candidate + tick) }, execFake(work)) } catch (error) { errorMessage = String(error.message) }
  checkTrue('G5 含空格无效证据不提交且保留草稿：' + expected, errorMessage.includes(expected) && evidenceCalls.length === before[0] && evidenceReplaceCalls.length === before[1] + 1)
}


// 证据行号只接受从1开始的单行号：保留前导零，拒绝全零端点。
const probeArgs = (range, line) => ({ fileMap: [], focusAreas: [{ path: 'a.txt', range, note: '重点' }], exclusions: [], background: [], evidence: [{ path: 'a.txt', line, value: 'v' }] })
for (const value of ['0', 'L0', '00', '0-0', 'L0-1']) checkTrue('G5 非法零端点拒绝 ' + value, validateProbe(probeArgs(value, '1'), work) !== null)
for (const value of ['1', 'L1', '001', 'L001', '1-2', 'L001-002']) check('G5 合法正端点通过 ' + value, validateProbe(probeArgs(value, value.split('-')[0]), work), null)
checkTrue('G5 evidence 行号0拒绝', validateProbe(probeArgs('1', '0'), work) !== null)
checkTrue('G5 evidence 行号L0拒绝', validateProbe(probeArgs('1', 'L0'), work) !== null)
const maxTasks = saveContractNamespace.SAVE_PLAN_LIMITS.maxTasks
const atLimit = makeG3Fixture({ slug: 'max-boundary', taskCount: maxTasks })
const extraTask = makeG3Fixture({ slug: 'over-max' })
const extraTaskBody = (text) => text.slice(text.indexOf('[任务1]')).split('[检查1]')[0].trimEnd().replace('[任务1]', '[任务' + (maxTasks + 1) + ']')
const overMaxTasksFixture = {
  spec: { ...atLimit.spec, tasks: [...atLimit.spec.tasks, extraTask.spec.tasks[0]] },
  plan: atLimit.plan + '\n' + extraTaskBody(extraTask.plan) + '\n',
  checklist: atLimit.checklist.replace('[检查1] G3共享合同与正文复核', extraTaskBody(extraTask.checklist) + '\n\n[检查1] G3共享合同与正文复核'),
}
const overMaxTasksValidation = validateSavePlanContract(overMaxTasksFixture.plan, overMaxTasksFixture.checklist)
checkTrue('G5 任务数上限诊断模板给出任务数修复提示', typeof overMaxTasksValidation.error === 'string' && overMaxTasksValidation.error.includes('字段「任务数」值「' + (saveContractNamespace.SAVE_PLAN_LIMITS.maxTasks + 1) + '」') && overMaxTasksValidation.error.includes('任务数不得超过 ' + saveContractNamespace.SAVE_PLAN_LIMITS.maxTasks + ' 个'))
check('G5-07 恰 20 个任务仍通过', validateSavePlanContract(atLimit.plan, atLimit.checklist).ok, true)
const overPlan = overMaxTasksFixture.plan.replace('- 依赖：无', '- 依赖：[任务99]')
for (const [plan, checklist, expected] of [
  [overPlan, atLimit.checklist, ['plan']],
  [atLimit.plan, overMaxTasksFixture.checklist, ['checklist']],
  [overPlan, overMaxTasksFixture.checklist, ['plan', 'checklist']],
]) {
  const outcome = validateSavePlanContract(plan, checklist)
  check('G5-07 超限侧和诊断优先级 ' + expected.join('+'), [outcome.limitExceeded, outcome.diagnostics.map((item) => [item.document, item.field])], [false, expected.map((doc) => [doc, '任务数'])])
  checkTrue('G5-07 超限提示拆分，不继续依赖 ' + expected.join('+'), outcome.error.includes('拆分方案与对应验收') && !outcome.error.includes('任务99'))
}
const cutoffEffects = []
let cutoffFiles = []
const cutoffFactory = createSaveToolFactories({
  savePlanDir: '.extra-plan',
  atomicCommit: () => cutoffEffects.push('commit'),
  atomicReplace: (_dir, files) => { cutoffEffects.push('replace'); cutoffFiles = files },
  getPathContext: () => { cutoffEffects.push('context'); return pathContextForDir(work) },
})
const cutoffSpec = structuredClone(overMaxTasksFixture.spec)
cutoffSpec.tasks[0].dependsOn = [99]
let cutoffError = ''
try { await cutoffFactory.defineSavePlan().execute({ spec: cutoffSpec }, execFake(work)) } catch (error) { cutoffError = String(error.message) }
const [cutoffPlan, cutoffCheck] = cutoffFiles
const cutoffBase = cutoffPlan?.name.slice('方案-'.length, -'.md_mid'.length)
const cutoffPair = cutoffPlan && cutoffCheck && saveContractNamespace.readSpecDraftPair(cutoffBase, cutoffPlan.content, cutoffCheck.content)
checkTrue('G5-07 spec 任务超限早停，只保留原值待修区，不进入依赖校验或正式提交', cutoffError.includes('spec.tasks') && cutoffError.includes('拆分') && !cutoffError.includes('dependsOn') && cutoffEffects.join(',') === 'context,replace' && includesG3DraftHint(cutoffError, cutoffFiles) && cutoffPair?.json && JSON.stringify(JSON.parse(cutoffPair.json)) === JSON.stringify(cutoffSpec))
}

check('S14 冒烟捕获 save_probe 工具定义', saveProbeDef !== undefined && typeof saveProbeDef.execute === 'function', true)
check('S15 冒烟捕获 save_plan 工具定义', savePlanDef !== undefined && typeof savePlanDef.execute === 'function', true)
const savePlanDefinitionShape = (definition) => definition === undefined ? null : { name: definition.name, description: definition.description, parameters: definition.parameters, outputSchema: definition.output === undefined ? undefined : definition.output.schema }
checkTrue('G3-H main/planner 共用同一save_plan合同', JSON.stringify(savePlanDefinitionShape(smokeMainPlanDef)) === JSON.stringify(savePlanDefinitionShape(smokePlannerPlanDef)))
check('G3-H save_plan structured schema只声明paths', Object.keys(savePlanDef.output.schema.properties), ['paths'])
const savePlanPublicDescription = String(savePlanDef.description || '')
// 参数侧只声明一个 spec：参数描述断言用 spec 能力短语名单。
const savePlanParameters = savePlanDef.parameters !== null && typeof savePlanDef.parameters === 'object' ? savePlanDef.parameters : {}
const savePlanParameterProperties = savePlanParameters.properties !== null && typeof savePlanParameters.properties === 'object' ? savePlanParameters.properties : {}
const savePlanSpecParameter = savePlanParameterProperties.spec !== null && typeof savePlanParameterProperties.spec === 'object' ? savePlanParameterProperties.spec : {}
const savePlanTaskNameParameter = savePlanParameterProperties.taskName !== null && typeof savePlanParameterProperties.taskName === 'object' ? savePlanParameterProperties.taskName : {}
const savePlanSpecDescription = String(savePlanSpecParameter.description || '')
// 能力短语分布在公开用途、spec 参数描述与 spec 子 schema 里，合并后按名单锁定（不锁具体措辞）。
const savePlanCapabilityText = savePlanPublicDescription + savePlanSpecDescription + JSON.stringify(savePlanSpecParameter) + String(savePlanTaskNameParameter.description || '')
  checkTrue('G3-H save_plan公开用途简明，只说明输入和返回', ['spec', '方案', '验收', '两条路径'].every((phrase) => savePlanPublicDescription.includes(phrase)) && !/批准|派遣|执行/.test(savePlanPublicDescription))
checkTrue('G3-H save_plan参数改为spec能力短语', ['spec', 'anchor', 'operation', 'checks', '修改', '新建', '删除', '生成', '原文', '复制', '首行', '两端'].every((phrase) => savePlanCapabilityText.includes(phrase)))
checkTrue('G3-H save_plan spec结构字段可发现', ['dispatchNote', 'reviewNote', 'tasks', 'files', 'points', 'acceptance', 'dependsOn', 'formalAcceptance', 'checks'].every((phrase) => savePlanCapabilityText.includes(phrase)))
checkTrue('G3-H save_plan参数只接受spec且不再接受字符串plan/checklist', JSON.stringify(savePlanParameters.required) === JSON.stringify(['spec']) && JSON.stringify(Object.keys(savePlanParameterProperties).sort()) === JSON.stringify(['spec', 'taskName']) && savePlanParameters.additionalProperties === false && savePlanSpecParameter.additionalProperties === false)

// ── ④b G3 合同夹具与早拒回归（矩阵 A/E/H；spec 为唯一入参真源，正文由渲染器给出） ───────
// spec 渲染口径=插件真实执行口径：normalize → 按真实源文件锚点反查回填修改位置 → 渲染两份正文。
function g3SpecRender(spec, root = work) {
  const model = normalizeG3Spec(spec)
  if (model.diagnostics.length === 0) {
    const resolver = createG3SourceResolver(pathContextForDir(root))
    const lookupFiles = (files) => {
      for (const file of files) {
        if (file.operation !== 'modify') continue
        let entry
        try { entry = resolver.resolve(file.path, { encoding: file.encoding }) } catch (error) { continue }
        for (const point of file.points) lookupG3Anchor(entry, file.path, point)
      }
    }
    for (const task of model.tasks) lookupFiles(task.files)
    if (model.closure !== null) lookupFiles(model.closure.files)
  }
  return { plan: renderG3PlanMarkdown(model), checklist: renderG3ChecklistMarkdown(model), diagnostics: model.diagnostics }
}
// 备份目录时间戳只在转正落盘前补一次（草稿与渲染不补）：仅当行尾恰好是「单连字符 + 14 位数字」这 15 个字符时剥掉。
// 剥离前后长度差必须恰为 15，且被剥段必须逐字匹配 /^-\d{14}$/；任一条不成立就原样返回，让逐字比对失败暴露问题，
// 不得静默放行，也不得在剥离里顺带做空白、换行、路径分隔符等任何其它归一化。
function g3PromotedTextOf(text) {
  const lf = String.fromCharCode(10)
  return String(text).split(lf).map((line) => {
    if (!line.startsWith('- 备份目录：')) return line
    const stripped = line.slice(0, -15)
    const removed = line.slice(-15)
    return line.length - stripped.length === 15 && /^-\d{14}$/.test(removed) ? stripped : line
  }).join(lf)
}
// 操作中文名 → spec operation；spec.points 字段按 g3Point 形状映射（location 改由锚点反查派生，range 用于限定区间）。
function g3SpecOperation(operation) {
  if (operation === '新建') return 'create'
  if (operation === '删除') return 'delete'
  if (operation === '生成') return 'generate'
  return 'modify'
}
function g3SpecPoint(path, operation, point = {}) {
  const specPoint = {
    action: point.action === undefined ? (operation === 'modify' ? '修改 ' + path : point.action) : point.action,
    acceptance: {
      location: point.acceptance === undefined ? '修改后的 ' + path + ' 结构和行为成立' : point.acceptance,
      expectations: point.expectations === undefined ? ['文件内容与行为可复核'] : point.expectations,
    },
  }
  if (operation === 'modify') {
    specPoint.anchor = point.anchor === undefined ? 'fixture ' + path : point.anchor
    if (point.range !== undefined) specPoint.range = point.range
  }
  if (operation === 'generate') {
    if (point.sources !== undefined) specPoint.generationSources = point.sources
    if (point.commands !== undefined) specPoint.generationCommand = point.commands[0]
    if (point.outputs !== undefined) specPoint.generationOutputs = point.outputs
  }
  return specPoint
}
function g3Point(id, path, operation = '修改') {
  if (operation === '生成') return { id, location: '', anchor: '', action: '生成 ' + path, acceptance: '生成产物存在且来源可追溯', expectations: ['生成结构可复核'], sources: ['fixtures/generator-source.txt'], commands: ['node generator.mjs'], outputs: ['生成 ' + path] }
  if (operation === '新建') return { id, location: '', anchor: '', action: '新建 ' + path, acceptance: '文件存在且内容可读', expectations: ['新建目标存在'] }
  if (operation === '删除') return { id, location: '', anchor: '', action: '整文件删除，理由是测试替换；清理全部引用和调用', acceptance: '旧文件不存在且引用清理', expectations: ['删除理由和引用清理可复核'] }
  return { id, location: 'L1-1', range: 'L1-1', anchor: 'fixture ' + path, action: '修改 ' + path, acceptance: '修改后的 ' + path + ' 结构和行为成立', expectations: ['文件内容与行为可复核'] }
}
function g3Record(path, role = 'main', operation = '修改', pointId = 'M1') {
  g3EnsureSource(path, 'fixture ' + path + '\n')
  return { path, role, operation, points: [g3Point(pointId, path, operation)] }
}
// 夹具唯一真源改成 spec：正文=normalize→锚点反查→渲染产物，结构/摘要/检查引用全部由插件派生。
function g3SpecFiles(records) {
  return records.map((record) => {
    const operation = g3SpecOperation(record.operation)
    const file = { path: record.path, operation, points: record.points.map((point) => g3SpecPoint(record.path, operation, point)) }
    if (operation === 'modify') file.encoding = record.encoding === undefined ? 'utf-8' : record.encoding
    return file
  })
}
function g3FixtureSpec({ slug = 'fixture', related = false, dependent = false, closure = false, closureFile = true, global = false, taskCount = 1, resourceConflict = false, pad = '' } = {}) {
  const count = taskCount
  const taskIds = Array.from({ length: count }, (_, index) => index + 1)
  const tasks = []
  for (const id of taskIds) {
    const file = 'fixtures/' + slug + '-task-' + id + '.mjs'
    const relatedFiles = related && id === 1 ? ['fixtures/' + slug + '-helper-' + id + '.mjs'] : []
    const fileRecords = [g3Record(file, 'main')]
    for (const relatedPath of relatedFiles) fileRecords.push(g3Record(relatedPath, 'related'))
    const task = {
      title: 'G3真实合同任务' + pad,
      group: 'G' + id,
      expectations: ['合同任务' + id + '的交付结果可复核' + pad],
      selfChecks: ['运行有限结构与落盘断言' + pad],
      prohibitions: ['不得把任意占位正文当作合法成功输入' + pad],
      formalAcceptance: count > 1 && id === 2 ? ['check-1', 'check-2'] : ['check-1'],
      files: g3SpecFiles(fileRecords),
    }
    if (dependent && id === 2) {
      task.dependsOn = [1]
      task.dependencyReason = '先完成任务1再实现任务2'
    }
    if (resourceConflict) task.resources = 'g3-shared-fixture-resource'
    tasks.push(task)
  }
  const spec = {
    backupFolder: 'g3-fixture-backup-20261213233049',
    dispatchNote: '本夹具声明实际任务、文件、依赖与执行组，完成后按原文冻结并验收',
    reviewNote: '按任务和检查ID复核合同，漏项、矛盾与过期证据不得通过',
    tasks,
    checks: [{ id: 'check-1', title: 'G3共享合同与正文复核', reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['逐字读取方案、验收及任务文件范围'], evidence: ['两份正文逐字一致，结构摘要与覆盖范围可复核'] }],
  }
  if (related) spec.groups = [{ id: 'G1', reason: '关联文件必须与主文件共同修改并核对' }]
  if (count > 1) spec.checks.push({ id: 'check-2', title: 'G3第二验收组独立复核', reviewGroup: 'R2', evidenceMode: '只读复核', workdir: '.', checks: ['复核第二任务依赖、执行组与R组分工'], evidence: ['真实依赖或独立组状态与文件所有权符合合同'] })
  if (closure) {
    const closurePath = 'fixtures/' + slug + '-closure.mjs'
    const closureSpec = {
      actions: ['核对全部数字任务交付并更新收尾文件'],
      selfChecks: ['确认收尾文件与冻结源状态一致'],
      expectations: ['收尾结果独立且覆盖全部任务'],
      prohibitions: ['收尾不得重写数字任务文件'],
      formalAcceptance: ['check-1'],
    }
    if (closureFile) closureSpec.files = g3SpecFiles([g3Record(closurePath, 'closure')])
    spec.closure = closureSpec
  }
  if (global) spec.globalAcceptance = { expectations: ['任务、收尾与共享检查覆盖完整'], prohibitions: ['不得以单组或过期证据推断全局通过'], formalAcceptance: ['check-1'] }
  return spec
}
function makeG3Fixture(options = {}) {
  const spec = g3FixtureSpec(options)
  const rendered = g3SpecRender(spec)
  return {
    plan: rendered.plan,
    checklist: rendered.checklist,
    spec,
    diagnostics: rendered.diagnostics,
    taskCount: options.taskCount === undefined ? 1 : options.taskCount,
    related: options.related === true,
    dependent: options.dependent === true,
    closureEnabled: options.closure === true,
    globalEnabled: options.global === true,
  }
}
const g3ShortText = {
  plan: ['- 派遣说明：x', '[任务1] x', '- 主文件：a', '- 文件操作：新建', '- 修改点：M1', '- 修改：x', '- 执行组：G1', '- 依赖：无', '- 依赖理由：无', '- 分组理由：无', '- 自检：x'].join('\n'),
  checklist: ['- 验收说明：x', '[任务1] x', '- 主文件：a', '- 文件操作：新建', '- 对应修改点：M1', '- 验收定位：文件a存在', '- 期望：x', '- 禁止：x', '- 正式验收：[检查1]', '[检查1] x', '- 验收组：R1', '- 取证方式：只读复核', '- 工作目录：.', '- 检查：x', '- 验收证据：x'].join('\n'),
}
const shortValidation = validateSavePlanContract(g3ShortText.plan, g3ShortText.checklist)
checkTrue('G3-A 纯validator允许短正文且不受factory长度门槛影响', shortValidation.ok === true && g3ShortText.plan.length < 200 && g3ShortText.checklist.length < 200)
const g3FixtureCases = [
  ['G3-A 单任务单文件无可选块', makeG3Fixture({ slug: 'one-task-file' })],
  ['G3-B 单任务关联文件', makeG3Fixture({ slug: 'one-task-related', related: true })],
  ['G3-E 单任务仅收尾', makeG3Fixture({ slug: 'one-task-closure', closure: true })],
  ['G3-E 单任务无文件收尾', makeG3Fixture({ slug: 'one-task-closure-nofile', closure: true, closureFile: false })],
  ['G3-E 单任务仅全局', makeG3Fixture({ slug: 'one-task-global', global: true })],
  ['G3-C 双任务独立双组共享检查', makeG3Fixture({ slug: 'two-task-independent', taskCount: 2 })],
  ['G3-C 双任务真实依赖', makeG3Fixture({ slug: 'two-task-dependent', taskCount: 2, dependent: true })],
  ['G3-E 双任务收尾全局组合', makeG3Fixture({ slug: 'two-task-closure-global', taskCount: 2, closure: true, global: true })],
]
await runG5EvidenceCases()
const g3Validations = new Map()
// 渲染器自足性（原“已知缺口”翻转加强）：收尾期望必须由渲染器直接写出，渲染产物不做任何人工补行即过合同。
const g3ClosureExpectationText = '收尾结果独立且覆盖全部任务'
const g3NoFileClosureLabel = 'G3-E 单任务无文件收尾'
const g3ClosureBlockWithoutExpectation = '[收尾]' + String.fromCharCode(10) + '- 禁止：收尾不得重写数字任务文件'
const g3ClosureBlockWithExpectation = '[收尾]' + String.fromCharCode(10) + '- 期望：' + g3ClosureExpectationText + String.fromCharCode(10) + '- 禁止：收尾不得重写数字任务文件'
for (const [label, fixture] of g3FixtureCases) {
  const validation = validateSavePlanContract(fixture.plan, fixture.checklist)
  g3Validations.set(label, validation)
  checkTrue(label + ' 真实validator通过且零诊断', validation.ok === true && Array.isArray(validation.diagnostics) && validation.diagnostics.length === 0 && validation.error === undefined)
  if (label === g3NoFileClosureLabel) {
    // 翻转 1：原断言「缺收尾期望被合同拒绝」→ 现在同一 spec 渲染后直接通过，且诊断为空。
    checkTrue(label + ' 渲染器自足：无收尾文件时同一 spec 渲染后合同通过且零诊断', validation.ok === true && validation.diagnostics.length === 0 && fixture.plan.length > 0 && fixture.checklist.includes('- 期望：' + g3ClosureExpectationText))
    // 翻转 2：原断言「人工补期望行后通过」→ 现在不需要补任何行，渲染器已把收尾期望写在「- 禁止：」之前。
    checkTrue(label + ' 渲染器自足：收尾期望行由渲染器写出且无人工补行痕迹', fixture.checklist.includes(g3ClosureBlockWithExpectation) && !fixture.checklist.includes(g3ClosureBlockWithoutExpectation) && fixture.checklist.split('- 期望：' + g3ClosureExpectationText).length - 1 === 1)
  }
  checkTrue(label + ' factory两正文各至少200字符', fixture.plan.length >= 200 && fixture.checklist.length >= 200)
}
// 收尾期望渲染是全体收尾夹具的能力（不依赖具体某个用例）。
for (const [label, fixture] of g3FixtureCases.filter((entry) => entry[1].closureEnabled)) {
  checkTrue(label + ' 收尾期望由渲染器渲染（不依赖人工补行）', fixture.checklist.includes('- 期望：' + g3ClosureExpectationText))
}
const independentSummary = g3Validations.get('G3-C 双任务独立双组共享检查').summary
check('G3-C 独立双组均为初始可派且共享检查覆盖两任务', independentSummary.groups.map((group) => [group.group, group.groupDependsOn, group.initialState]), [['G1', [], 'eligible'], ['G2', [], 'eligible']])
check('G3-D R组独立且共享检查覆盖正确', [independentSummary.reviewGroups.map((group) => group.reviewGroup), independentSummary.checks.map((item) => item.coverage.tasks)], [['R1', 'R2'], [[1, 2], [2]]])
const dependentSummary = g3Validations.get('G3-C 双任务真实依赖').summary
check('G3-C 真实依赖折叠为G2等待G1交付', dependentSummary.groups.map((group) => [group.group, group.groupDependsOn, group.initialState]), [['G1', [], 'eligible'], ['G2', ['G1'], 'waiting']])
for (const [label, fixture] of g3FixtureCases.filter((entry) => entry[1].taskCount === 1)) {
  const summary = g3Validations.get(label).summary
  check(label + ' 收尾/全局组合标志', [summary.hasClosure, summary.hasGlobalAcceptance], [fixture.closureEnabled, fixture.globalEnabled])
  if (label === g3NoFileClosureLabel) {
    // 翻转 3：原断言「合同失败且无 summary」→ 现在成功产出 summary，且摘要字符数在 SAVE_PLAN_LIMITS 上限内。
    checkTrue(label + ' 成功时产出 summary 且 summaryCharCount 在 limits 内', summary !== null && typeof summary === 'object' && summary.hasClosure === true && Number.isInteger(summary.summaryCharCount) && summary.summaryCharCount > 0 && summary.summaryCharCount <= saveContractNamespace.SAVE_PLAN_LIMITS.maxSummaryChars)
  }
}
const closureGlobalSummary = g3Validations.get('G3-E 双任务收尾全局组合').summary
check('G3-E 双任务收尾全局组合标志', [closureGlobalSummary.hasClosure, closureGlobalSummary.hasGlobalAcceptance], [true, true])
check('G3-F fileCount/totalFileCount包含收尾文件', [closureGlobalSummary.taskFileCount, closureGlobalSummary.closureFileCount, closureGlobalSummary.fileCount, closureGlobalSummary.totalFileCount], [2, 1, 3, 3])

// ── 渲染器 totality（结构性防御）：覆盖性 spec 逐个渲染并直呼 validator，必须全部 ok=true、零诊断 ──
// 作用：校验器以后新增任何必填字段而渲染器没跟上时，这条断言会立刻失败（缺口不会再潜伏到某个具体用例）。
const g3LFChar = String.fromCharCode(10)
function g3TotalityPoint(path, extra = {}) {
  return Object.assign({ action: '修改 ' + path, anchor: 'fixture ' + path, range: 'L1-1', acceptance: { location: '修改后的 ' + path + ' 结构和行为成立', expectations: ['点级期望：行为可复核'] } }, extra)
}
function g3TotalityBaseSpec(label) {
  const path = 'fixtures/totality-' + label + '.mjs'
  g3EnsureSource(path, 'fixture ' + path + g3LFChar)
  return {
    backupFolder: 'g3-totality-bk-20261213233049',
    dispatchNote: '渲染器 totality 夹具：' + label,
    reviewNote: '渲染器 totality 验收：' + label,
    tasks: [{ title: 'totality 任务' + label, group: 'G1', selfChecks: ['核对 totality 结构'], prohibitions: ['不得把占位正文当作合法输入'], formalAcceptance: ['check-1'], files: [{ path, operation: 'modify', encoding: 'utf-8', points: [g3TotalityPoint(path)] }] }],
    checks: [{ id: 'check-1', title: 'totality 检查' + label, reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['核对 totality 检查动作'], evidence: ['totality 证据可复核'] }],
  }
}
const g3TotalitySpecs = [
  ['无收尾', g3FixtureSpec({ slug: 'totality-plain' })],
  ['有收尾文件', g3FixtureSpec({ slug: 'totality-closure-file', closure: true })],
  ['无收尾文件但收尾带期望', g3FixtureSpec({ slug: 'totality-closure-nofile', closure: true, closureFile: false })],
  ['任务级期望', (() => { const spec = g3TotalityBaseSpec('task-expectation'); spec.tasks[0].expectations = ['任务级期望：结构与行为成立']; return spec })()],
  ['多点文件', (() => {
    const spec = g3TotalityBaseSpec('multi-point')
    spec.tasks[0].expectations = ['任务级期望：多点文件结构成立']
    const path = spec.tasks[0].files[0].path
    writeFileSync(join(work, path), ['first ' + path, 'second ' + path].join(g3LFChar) + g3LFChar)
    spec.tasks[0].files[0].points = [
      { action: '修改 ' + path + ' 第一点', anchor: 'first ' + path, range: 'L1-1', acceptance: { location: '第一点结构成立', expectations: ['第一点期望'] } },
      { action: '修改 ' + path + ' 第二点', anchor: 'second ' + path, range: 'L2-2', acceptance: { location: '第二点结构成立', expectations: ['第二点期望'] } },
    ]
    return spec
  })()],
  ['生成操作', (() => {
    const spec = g3TotalityBaseSpec('generate')
    spec.tasks[0].expectations = ['任务级期望：生成产物可复核']
    const path = 'fixtures/totality-generated.txt'
    g3EnsureSource('fixtures/totality-generator-source.txt', 'generator source' + g3LFChar)
    spec.tasks[0].files[0] = { path, operation: 'generate', points: [{ action: '生成 ' + path, generationSources: ['fixtures/totality-generator-source.txt'], generationCommand: 'node generator.mjs', generationOutputs: ['生成 ' + path], acceptance: { location: '生成产物存在且来源可追溯', expectations: ['生成结构可复核'] } }] }
    return spec
  })()],
  ['全局验收', g3FixtureSpec({ slug: 'totality-global', global: true })],
  ['多检查', g3FixtureSpec({ slug: 'totality-two-checks', taskCount: 2 })],
]
const g3TotalityResults = g3TotalitySpecs.map(([label, spec]) => {
  const rendered = g3SpecRender(spec)
  const validation = validateSavePlanContract(rendered.plan, rendered.checklist)
  return {
    label,
    renderDiagnostics: rendered.diagnostics.length,
    ok: validation.ok,
    validationDiagnostics: Array.isArray(validation.diagnostics) ? validation.diagnostics.length : -1,
    error: validation.error === undefined ? '' : String(validation.error).slice(0, 160),
    parserDiagnostics: parseG3TaskDocument(rendered.plan, 'plan').diagnostics.length + parseG3TaskDocument(rendered.checklist, 'checklist').diagnostics.length,
  }
})
check('G3-I 渲染器totality覆盖清单完整（8类）', g3TotalityResults.map((item) => item.label), ['无收尾', '有收尾文件', '无收尾文件但收尾带期望', '任务级期望', '多点文件', '生成操作', '全局验收', '多检查'])
check('G3-I 渲染器totality：覆盖性spec渲染后全部通过contract（新增必填字段未渲染会立刻在此失败）', g3TotalityResults.filter((item) => item.renderDiagnostics !== 0 || item.parserDiagnostics !== 0 || item.ok !== true || item.validationDiagnostics !== 0).map((item) => [item.label, item.error]), [])

const g3ScopeSpec = g3FixtureSpec({ slug: 'scope-roundtrip', related: true, closure: true })
g3ScopeSpec.tasks[0].expectations = ['整个任务的链接都可用']
g3ScopeSpec.closure.resources = 'report-index'
const g3ScopePair = g3SpecRender(g3ScopeSpec)
const g3ScopeValidation = validateSavePlanContract(g3ScopePair.plan, g3ScopePair.checklist)
const g3ScopeTask = g3ScopeValidation.summary?.tasks[0]
const g3ScopeClosure = g3ScopeValidation.summary?.closure
checkTrue('G3-I 整体期望和收尾动作不混入文件点，收尾资源往返保留', g3ScopeValidation.ok && g3ScopeTask.acceptanceFileRecords.every((file) => file.points[0].expectations.join() === '文件内容与行为可复核') && g3ScopeClosure.fileRecords[0].points[0].actions.join() === g3ScopeSpec.closure.files[0].points[0].action && g3ScopeClosure.acceptanceFileRecords[0].points[0].expectations.join() === '文件内容与行为可复核' && g3ScopeClosure.resources.join() === 'report-index')
// ── ④c G3 永久逐文件/操作/源核实矩阵（每个负例从完整合法基底单点破坏） ──
function g3OperationRecord(path, operation, pointOverrides = {}) {
  if (operation === '修改' || operation === '删除') g3EnsureSource(path, 'fixture ' + path + '\n')
  if (operation === '生成') g3EnsureSource('fixtures/generator-source.txt', 'generator source\n')
  const point = Object.assign(g3Point('M1', path, operation), pointOverrides)
  return { path, role: 'main', operation, points: [point] }
}
function g3OperationSpec(record) {
  const operation = g3SpecOperation(record.operation)
  const file = { path: record.path, operation, points: record.points.map((point) => g3SpecPoint(record.path, operation, point)) }
  if (operation === 'modify') {
    if (record.encoding !== null) file.encoding = record.encoding === undefined ? 'utf-8' : record.encoding
  } else if (record.encoding !== undefined && record.encoding !== null) {
    file.encoding = record.encoding
  }
  return {
    backupFolder: 'g3-op-backup-20261213233049',
    dispatchNote: '操作矩阵使用真实文件与独立修改点',
    reviewNote: '逐文件核对操作、定位与客观结果',
    tasks: [{
      title: 'G3真实合同任务',
      group: 'G1',
      expectations: ['任务级期望：操作矩阵结果可复核'],
      selfChecks: ['运行有限结构与落盘断言'],
      prohibitions: ['不得把任意占位正文当作合法成功输入'],
      formalAcceptance: ['check-1'],
      files: [file],
    }],
    checks: [{ id: 'check-1', title: '操作矩阵检查', reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['读取真实短源并核对结果'], evidence: ['源核实与落盘结果可复核'] }],
  }
}
function g3OperationPair(record) {
  const spec = g3OperationSpec(record)
  const rendered = g3SpecRender(spec)
  return { plan: rendered.plan, checklist: rendered.checklist, spec, diagnostics: rendered.diagnostics }
}
const opEditPair = g3OperationPair(g3OperationRecord('fixtures/op-edit.txt', '修改'))
const opNewPair = g3OperationPair(g3OperationRecord('fixtures/op-new.txt', '新建'))
const opDeletePair = g3OperationPair(g3OperationRecord('fixtures/op-delete.txt', '删除'))
const opGeneratePair = g3OperationPair(g3OperationRecord('fixtures/op-generated.txt', '生成'))
const opValidations = [opEditPair, opNewPair, opDeletePair, opGeneratePair].map((pair) => validateSavePlanContract(pair.plan, pair.checklist))
checkTrue('G3-I 四操作纯validator合法基底全部通过', opValidations.every((result) => result.ok === true))
// 夹具正文全部由渲染器给出：直呼 parser 必须 0 诊断（渲染单行化是第一道防线、续行诊断是第二道防线的共同前提）。
const g3FixtureDocPairs = g3FixtureCases.map(([label, fixture]) => [label, fixture]).concat([
  ['操作矩阵·修改', opEditPair],
  ['操作矩阵·新建', opNewPair],
  ['操作矩阵·删除', opDeletePair],
  ['操作矩阵·生成', opGeneratePair],
])
const g3FixtureParserDiagnostics = g3FixtureDocPairs.flatMap(([label, pair]) => [
  [label + ' plan', parseG3TaskDocument(pair.plan, 'plan').diagnostics.length],
  [label + ' checklist', parseG3TaskDocument(pair.checklist, 'checklist').diagnostics.length],
])
check('G3-I 全部夹具正文直呼parser诊断0', g3FixtureParserDiagnostics.filter((entry) => entry[1] !== 0).map((entry) => entry[0]), [])
const opAtomic = []
const opReplace = []
// M1 补强：atomicReplace 桩在记录调用的同时真实写盘（参数形状与 save-persistence.atomicReplace 一致：
// (dir, files[{ name, content }])），使「零正式工件」断言里的树快照取证不再是空真——只有真落了盘，
// 新增目录项才可能被枚举出来并与调用参数逐名、逐内容比对；记录形状仍与旧桩一致（push 原始 args）。
function g3AtomicReplaceStub(...args) {
  opReplace.push(args)
  const dir = args[0]
  const files = args[1]
  if (typeof dir !== 'string') throw new Error('G3 夹具：atomicReplace 桩收到非法目录 ' + JSON.stringify(dir))
  if (!Array.isArray(files)) throw new Error('G3 夹具：atomicReplace 桩收到非法文件清单 ' + JSON.stringify(files))
  mkdirSync(dir, { recursive: true })
  for (const file of files) {
    if (file === null || typeof file !== 'object' || typeof file.name !== 'string' || typeof file.content !== 'string') throw new Error('G3 夹具：atomicReplace 桩收到非法文件记录 ' + JSON.stringify(file))
    writeFileSync(join(dir, file.name), file.content, 'utf8')
  }
}
const opFactory = createSaveToolFactories({ savePlanDir: '.extra-plan', atomicCommit: (...args) => opAtomic.push(args), atomicReplace: g3AtomicReplaceStub, getPathContext: (cwd) => pathContextForDir(cwd || work) })
const opDef = opFactory.defineSavePlan()
function g3TreeSnapshot(root) {
  const entries = []
  const visit = (dir, prefix = '') => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const relativePath = prefix + entry.name
      entries.push(entry.isDirectory() ? relativePath + '/' : relativePath)
      if (entry.isDirectory()) visit(join(dir, entry.name), relativePath + '/')
    }
  }
  visit(root)
  return entries.sort()
}
function g3SourceBaseParts(value) {
  const match = String(value).match(/-(\d{17})-\d+-(\d+)$/)
  return match === null ? null : { stamp: match[1], sequence: Number(match[2]) }
}
// base 计数器（saveArtifactBase）是模块级共享状态，按毫秒归零，工厂依赖里没有可注入的 base/时钟替身；
// 故在取样前把 Date 钉在固定毫秒，使「before 取样 → execute 内部铸造 → after 取样」三次调用同毫秒，
// 共享计数器的序号推进量才可精确比较（与下方 G3-H 非法合同矩阵同一做法），不再受毫秒边界抖动影响。
const g3SourceRealDate = globalThis.Date
const g3SourceFixedMillis = 1893456000789
class G3SourceFixedDate extends g3SourceRealDate {
  constructor(...args) { super(...(args.length === 0 ? [g3SourceFixedMillis] : args)) }
}
// 夹具用 spec：草稿=渲染产物（normalize→锚点反查→渲染）。
async function assertG3SourceFailure(label, fixture, expectedError, execCwd = work) {
  const sourceSpec = fixture.spec
  const pair = g3SpecRender(sourceSpec, execCwd)
  // 树快照以真实执行根（execCwd）为界：草稿落在该根下的 .extra-plan/draft，别名用例是独立 subject workspace。
  const beforeTree = existsSync(execCwd) ? g3TreeSnapshot(execCwd) : []
  const beforeAtomic = opAtomic.length
  const beforeReplace = opReplace.length
  let idReads = 0
  const sourceExec = { agent: { session: { header: { cwd: execCwd, get id() { idReads += 1; return 'g3-exec-1' } } } } }
  let error = ''
  let beforeParts = null
  let afterParts = null
  try {
    globalThis.Date = G3SourceFixedDate
    beforeParts = g3SourceBaseParts(saveArtifactBase('g3-source-failure', 'g3-source-failure'))
    try { await opDef.execute({ spec: sourceSpec, taskName: 'source-failure-' + label }, sourceExec) } catch (caught) { error = String(caught.message) }
    afterParts = g3SourceBaseParts(saveArtifactBase('g3-source-failure', 'g3-source-failure'))
  } finally {
    globalThis.Date = g3SourceRealDate
  }
  if (!error.includes(expectedError)) console.error('G3-K-ERROR ' + JSON.stringify({ scope: 'G3-K-source-failure', label, expectedError, actualError: error, execCwd }))
  checkTrue('G3-K ' + label + ' 源失败错误分类', error.includes(expectedError))
  // 失败在 .extra-plan/draft/ 落两份 .md_mid 草稿；正式工件只能走 atomicCommit。
  // M1 补强（真写盘取证）：桩已把调用参数真实写入 execCwd 下的 draft 目录，故此处比对的是磁盘实际新增项——
  // 新增项只允许 draft 目录本身与两份 .md_mid；磁盘文件名必须与调用参数逐名一致、内容逐字一致。
  // 旧版此处只枚举「桩未写盘的树」→ 新增项恒为空、every 空真，本断言才恒真。
  const lastReplace = opReplace[opReplace.length - 1]
  const replaceDir = lastReplace === undefined ? null : String(lastReplace[0])
  const replaceFiles = lastReplace === undefined || !Array.isArray(lastReplace[1]) ? [] : lastReplace[1]
  const draftRelativeDir = ['.extra-plan', 'draft'].join('/')
  const newEntries = existsSync(execCwd) ? g3TreeSnapshot(execCwd).filter((entry) => beforeTree.indexOf(entry) === -1) : []
  const newDirs = newEntries.filter((entry) => entry.endsWith('/'))
  const newFiles = newEntries.filter((entry) => !entry.endsWith('/'))
  checkTrue(
    'G3-K ' + label + ' 零正式工件：atomicCommit 零调用，新增项仅draft下两份真实落盘的md_mid',
    opAtomic.length === beforeAtomic
      && opReplace.length === beforeReplace + 1
      && lastReplace !== undefined
      && replaceDir !== null && replaceDir.endsWith(join('.extra-plan', 'draft'))
      && includesG3DraftHint(error, replaceFiles)
      && replaceFiles.every((file) => typeof file.name === 'string' && file.name.endsWith('.md_mid'))
      && newDirs.every((entry) => entry === '.extra-plan/' || entry === draftRelativeDir + '/')
      && newFiles.length === 2
      && newFiles.every((entry) => entry.startsWith(draftRelativeDir + '/') && entry.endsWith('.md_mid'))
      && newFiles.map((entry) => entry.slice(draftRelativeDir.length + 1)).sort().join('|') === replaceFiles.map((file) => file.name).sort().join('|')
      // 有齿性：草稿正文是 spec-draft 封装 JSON，不等于渲染产物。
      // 桩写进盘的是 file.content，再读回与 file.content 相比等于自写自读、恒真零约束；故按 方案- 文件名推 base，
      // 用 readSpecDraftPair 解回封装，断言语义等价于本次入参 spec，并反向钉住：正文不是渲染产物。
      && replaceFiles.map((file) => (file.name.startsWith('方案-') ? 'plan' : file.name.startsWith('验收-') ? 'checklist' : '')).sort().join('|') === 'checklist|plan'
      && (() => {
        const planFile = replaceFiles.find((file) => String(file.name).startsWith('方案-'))
        const checkFile = replaceFiles.find((file) => String(file.name).startsWith('验收-'))
        if (planFile === undefined || checkFile === undefined) return false
        const base = String(planFile.name).slice('方案-'.length, -'.md_mid'.length)
        if (base === '' || String(checkFile.name) !== '验收-' + base + '.md_mid') return false
        const planText = readFileSync(join(replaceDir, planFile.name), 'utf8')
        const checkText = readFileSync(join(replaceDir, checkFile.name), 'utf8')
        const decoded = saveContractNamespace.readSpecDraftPair(base, planText, checkText)
        if (decoded === null || typeof decoded.json !== 'string') return false
        let specSame = false
        try { specSame = JSON.stringify(JSON.parse(decoded.json)) === JSON.stringify(sourceSpec) } catch { specSame = false }
        return specSame && planText !== pair.plan && checkText !== pair.checklist
      })(),
  )
  // 钉住时钟后差值恒定：before 取样推进一次 + execute 内部铸造一次 + after 取样推进一次 = 恰 2。
  // 失败路径完全不消耗 base 时差值为 1，重复消耗时差值 ≥ 3，两种回归都会在这里失败。
  checkTrue('G3-K ' + label + ' base序号每次调用只推进一次', beforeParts !== null && afterParts !== null && beforeParts.stamp === afterParts.stamp && afterParts.sequence === beforeParts.sequence + 2)
  check('G3-K ' + label + ' 为判定草稿落点读取session id恰一次', idReads, 1)
}
for (const [label, pair] of [['修改', opEditPair], ['新建', opNewPair], ['删除', opDeletePair], ['生成', opGeneratePair]]) {
  let error = null
  try { await opDef.execute({ spec: pair.spec, taskName: 'op-' + label }, execFake(work)) } catch (caught) { error = String(caught.message) }
  check('G3-I 工厂合法' + label + '真实源通过并双写', error, null)
}
check('G3-I 四操作合法工厂各一次atomic', opAtomic.length, 4)
const baseOneTask = g3FixtureCases[0][1]
const baseRelated = g3FixtureCases[1][1]
const invalidPairCheck = (label, pair, detail = '文件级任务合同校验不通过') => {
  const result = validateSavePlanContract(pair.plan, pair.checklist)
  checkTrue(label, result.ok === false && (detail === '' || String(result.error).includes(detail)))
  return result
}
const g3TwoTaskNegative = makeG3Fixture({ slug: 'two-task-negative', taskCount: 2 })
invalidPairCheck('G3-I 双任务非连续任务ID拒绝', {
  plan: g3TwoTaskNegative.plan.replace('[任务2] G3真实合同任务', '[任务3] G3真实合同任务2'),
  checklist: g3TwoTaskNegative.checklist.replace('[任务2] G3真实合同任务', '[任务3] G3真实合同任务2'),
}, '任务 ID 必须从 1 连续递增且不重复')
invalidPairCheck('G3-I 双任务重复任务ID拒绝', {
  plan: g3TwoTaskNegative.plan.replace('[任务2] G3真实合同任务', '[任务1] G3真实合同任务2'),
  checklist: g3TwoTaskNegative.checklist.replace('[任务2] G3真实合同任务', '[任务1] G3真实合同任务2'),
}, '任务 ID 不得重复')
invalidPairCheck('G3-I 关联文件串到主文件拒绝', {
  plan: baseRelated.plan,
  checklist: baseRelated.checklist.replace('fixtures/one-task-related-helper-1.mjs', 'fixtures/one-task-related-task-1.mjs'),
})
invalidPairCheck('G3-I 主文件重复记录拒绝', {
  plan: baseOneTask.plan.replace('- 执行组：G1', '- 主文件：fixtures/one-task-file-task-1.mjs\n- 文件操作：修改\n- 源编码：utf-8\n- 修改点：M2\n- 修改位置：L1\n- 定位锚点：fixture fixtures/one-task-file-task-1.mjs\n- 修改：重复记录\n- 执行组：G1'),
  checklist: baseOneTask.checklist.replace('- 正式验收：[检查1]', '- 主文件：fixtures/one-task-file-task-1.mjs\n- 文件操作：修改\n- 对应修改点：M2\n- 验收定位：重复记录存在\n- 期望：重复记录被拒\n- 正式验收：[检查1]'),
})
invalidPairCheck('G3-I 主文件有点但关联文件缺动作拒绝', {
  plan: baseRelated.plan.replace('- 关联文件：fixtures/one-task-related-helper-1.mjs\n- 文件操作：修改\n- 源编码：utf-8', '- 关联文件：fixtures/one-task-related-helper-1.mjs'),
  checklist: baseRelated.checklist,
})
invalidPairCheck('G3-I 同文件重复修改点ID拒绝', {
  plan: baseOneTask.plan.replace('- 修改点：M1', '- 修改点：M1\n- 修改点：M1'),
  checklist: baseOneTask.checklist,
})
invalidPairCheck('G3-I 验收额外文件记录拒绝', {
  plan: baseOneTask.plan,
  checklist: baseOneTask.checklist.replace('- 正式验收：[检查1]', '- 正式验收：[检查1]\n- 主文件：fixtures/extra.mjs'),
})
invalidPairCheck('G3-I 计划验收同文件操作不一致拒绝', {
  plan: baseOneTask.plan,
  checklist: baseOneTask.checklist.replace('- 文件操作：修改', '- 文件操作：删除'),
})
invalidPairCheck('G3-I 计划验收修改点集合不一致拒绝', {
  plan: baseOneTask.plan,
  checklist: baseOneTask.checklist.replace('- 对应修改点：M1', '- 对应修改点：M2'),
})
for (const [label, replacement] of [['缺失位置', ''], ['倒序位置', 'L2-1'], ['越界格式', 'L0'], ['不安全整数', 'L999999999999999999']]) {
  invalidPairCheck('G3-I ' + label + '拒绝', { plan: baseOneTask.plan.replace('- 修改位置：L1-1', '- 修改位置：' + replacement), checklist: baseOneTask.checklist })
}
for (const [label, replacement] of [['缺失锚点', ''], ['占位锚点', '执行时再找'], ['省略号锚点', '……']]) {
  invalidPairCheck('G3-I ' + label + '拒绝', { plan: baseOneTask.plan.replace('- 定位锚点：fixture fixtures/one-task-file-task-1.mjs', '- 定位锚点：' + replacement), checklist: baseOneTask.checklist })
}
for (const value of ['同方案', '同上', '同前', 'M1', 'L1', '略', '从略', '略过', '……']) {
  invalidPairCheck('G3-I 验收定位占位' + value + '拒绝', { plan: baseOneTask.plan, checklist: baseOneTask.checklist.replace('修改后的 fixtures/one-task-file-task-1.mjs 结构和行为成立', value) })
}
invalidPairCheck('G3-I 验收期望占位拒绝', { plan: baseOneTask.plan, checklist: baseOneTask.checklist.replace('- 期望：文件内容与行为可复核', '- 期望：同方案') })
invalidPairCheck('G3-I 新调用旧裸文件格式拒绝', { plan: baseOneTask.plan.replace(/\n- 文件操作：修改/g, '').replace(/\n- 修改点：M1/g, ''), checklist: baseOneTask.checklist })
invalidPairCheck('G3-I 生成来源/命令/产物错绑修改操作拒绝', { plan: baseOneTask.plan + '\n- 生成来源：fixtures/generator-source.txt\n- 生成命令：node generator.mjs\n- 生成产物：out', checklist: baseOneTask.checklist })
invalidPairCheck('G3-I 非生成仅有产物不能替代动作拒绝', { plan: opNewPair.plan.replace('- 修改：新建 fixtures/op-new.txt', '- 生成产物：out'), checklist: opNewPair.checklist })
invalidPairCheck('G3-I 生成缺来源拒绝', { plan: opGeneratePair.plan.replace('- 生成来源：fixtures/generator-source.txt', ''), checklist: opGeneratePair.checklist })
invalidPairCheck('G3-I 生成缺命令拒绝', { plan: opGeneratePair.plan.replace('- 生成命令：node generator.mjs', ''), checklist: opGeneratePair.checklist })
invalidPairCheck('G3-I 生成自源拒绝', { plan: opGeneratePair.plan.replace('fixtures/generator-source.txt', 'fixtures/op-generated.txt'), checklist: opGeneratePair.checklist })
invalidPairCheck('G3-I 删除动作缺整文件/理由/引用清理拒绝', { plan: opDeletePair.plan.replace('整文件删除，理由是测试替换；清理全部引用和调用', '删除文件'), checklist: opDeletePair.checklist })
invalidPairCheck('G3-I 新建伪填修改位置拒绝', { plan: opNewPair.plan.replace('- 修改：新建 fixtures/op-new.txt', '- 修改位置：L1\n- 修改：新建 fixtures/op-new.txt'), checklist: opNewPair.checklist }, '新建操作不得伪填修改位置或原文锚点')
// 同文件多点正例：两个独立点都绑定同一文件，验收点集合精确对应。
// 两点同文件：分别按各自修改范围的首行核对锚点。
const g3ModificationRows = (plan) => plan.split('\n').filter((line) => line.startsWith('- 修改位置：'))
g3EnsureSource('fixtures/multi-point.txt', ['fixture fixtures/multi-point.txt first', 'fixture fixtures/multi-point.txt second'].join(String.fromCharCode(10)) + String.fromCharCode(10))
const multiBytes = readFileSync(join(work, 'fixtures/multi-point.txt'))
const multiText = multiBytes.toString('utf8')
let multiLf = 0
for (const byte of multiBytes) if (byte === 0x0A) multiLf += 1
check('G3-I 同文件多点真实LF数', multiLf, 2)
check('G3-I 同文件多点实际两行内容', multiText.split(String.fromCharCode(10)), ['fixture fixtures/multi-point.txt first', 'fixture fixtures/multi-point.txt second', ''])
checkTrue('G3-I 同文件多点无字面反斜杠n', !multiText.includes(String.fromCharCode(92) + 'n'))
const multiRecord = { path: 'fixtures/multi-point.txt', role: 'main', operation: '修改', points: [g3Point('M1', 'fixtures/multi-point.txt'), g3Point('M2', 'fixtures/multi-point.txt', '修改')] }
multiRecord.points[0].anchor = 'multi-point.txt first'
multiRecord.points[0].range = 'L1-1'
multiRecord.points[1].location = 'L2-2'
multiRecord.points[1].range = 'L2-2'
multiRecord.points[1].anchor = 'fixture fixtures/multi-point.txt second'
const multiPair = g3OperationPair(multiRecord)
const multiContract = validateSavePlanContract(multiPair.plan, multiPair.checklist)
checkTrue('G3-I 同文件多点合法且summary保留两点', multiContract.ok === true)
const summaryProbe = multiContract.summary
autoSummaryCheck: {
  const records = summaryProbe.tasks[0].fileRecords
  checkTrue('G3-I summary逐文件记录操作/两修改点', records.length === 1 && records[0].operation === '修改' && records[0].points.length === 2)
}
const multiAtomicBefore = opAtomic.length
let multiError = null
try { await opDef.execute({ spec: multiPair.spec, taskName: 'multi-point' }, execFake(work)) } catch (caught) { multiError = String(caught.message) }
check('G3-I 同文件多点真实工厂通过', multiError, null)
check('G3-I 同文件多点真实工厂atomic恰增加1', opAtomic.length, multiAtomicBefore + 1)
check('G3-I 同文件多点的完整位置行按 M1/M2 顺序渲染', g3ModificationRows(multiPair.plan), ['- 修改位置：L1-1', '- 修改位置：L2-2'])
const multiMissingRangeSpec = structuredClone(multiPair.spec)
delete multiMissingRangeSpec.tasks[0].files[0].points[1].range
const multiMissingRangeDiagnostic = 'spec.tasks[0].files[0].points[1].range：modify 操作必须填写修改范围（range），如 L41-43 或 L41-41'
check('G3-I 同文件多点仅报第二点缺范围', normalizeG3Spec(multiMissingRangeSpec).diagnostics, [multiMissingRangeDiagnostic])
const multiMissingRangeAtomicBefore = opAtomic.length
let multiMissingRangeError = ''
try { await opDef.execute({ spec: multiMissingRangeSpec, taskName: 'multi-point-missing-range' }, execFake(work)) } catch (caught) { multiMissingRangeError = String(caught.message) }
checkTrue('G3-I 同文件第二点缺范围不级联且零正式提交', multiMissingRangeError.startsWith('save_plan: spec 结构规范失败：\n- ' + multiMissingRangeDiagnostic)
  && !/points\[0\]|锚点反查失败|锚点未找到|源文件核实失败/u.test(multiMissingRangeError) && opAtomic.length === multiMissingRangeAtomicBefore)
// 文本层源核实用例：手改/编辑后的正文只能由校验器 + 源核实判定，这条路径必须继续被锁住（不经工厂）。
function g3TextSourceFailure(pair, planText = pair.plan) {
  const contract = validateSavePlanContract(planText, pair.checklist)
  if (contract.ok !== true) return { stage: 'contract', error: String(contract.error) }
  try { verifyG3PlanSources(contract.summary, pathContextForDir(work)); return { stage: 'ok', error: '' } } catch (error) { return { stage: 'source', error: String(error.message) } }
}
function checkG3TextSourceFailure(label, outcome, expectedError) {
  checkTrue('G3-K ' + label + ' 文本层源失败错误分类', outcome.stage === 'source' && outcome.error.includes(expectedError))
}
const multiBadPair = { plan: multiPair.plan.replace('multi-point.txt second', 'missing multi-point second'), checklist: multiPair.checklist }
checkG3TextSourceFailure('同文件多点第二点错误', g3TextSourceFailure(multiBadPair), '修改范围首行不含定位锚点原文：fixtures/multi-point.txt#M2')
// 源字节格式：LF/CRLF/BOM/尾换行均按同一锚点口径接受。
for (const [label, path, bytes] of [
  ['LF', 'fixtures/format-lf.txt', Buffer.from('fixture fixtures/format-lf.txt\n', 'utf8')],
  ['CRLF', 'fixtures/format-crlf.txt', Buffer.from('\uFEFFfixture fixtures/format-crlf.txt\r\n', 'utf8')],
  ['尾换行', 'fixtures/format-tail.txt', Buffer.from('fixture fixtures/format-tail.txt\n\n', 'utf8')],
]) {
  writeFileSync(join(work, path), bytes)
  g3FixtureFiles.add(path)
  const pair = g3OperationPair(g3OperationRecord(path, '修改'))
  let error = null
  try { await opDef.execute({ spec: pair.spec, taskName: 'format-' + label }, execFake(work)) } catch (caught) { error = String(caught.message) }
  checkTrue('G3-I ' + label + '源文本合法且执行通过', error === null)
}
const m1Path = 'fixtures/m1-anchor.txt'
g3EnsureSource(m1Path, 'M1\n')
const m1Pair = g3OperationPair(g3OperationRecord(m1Path, '修改', { anchor: 'M1', acceptance: 'M1 符号存在且结构行为成立', action: '核对 M1 真实源锚点并保留行为' }))
checkTrue('G3-I 完整验收句与真实源锚点M1不误伤', validateSavePlanContract(m1Pair.plan, m1Pair.checklist).ok === true)
let m1Error = null
try { await opDef.execute({ spec: m1Pair.spec, taskName: 'm1-anchor' }, execFake(work)) } catch (caught) { m1Error = String(caught.message) }
check('G3-I 真实源锚点M1执行通过', m1Error, null)
// 真空/假空、非法UTF8、NUL均真实通过工厂源核实判定。
const emptyPath = 'fixtures/true-empty.txt'
writeFileSync(join(work, emptyPath), Buffer.alloc(0))
const emptyPair = g3OperationPair({ path: emptyPath, role: 'main', operation: '修改', points: [{ id: 'M1', location: '空文件', anchor: '空文件', action: '写入空文件内容', acceptance: '空文件改写后存在', expectations: ['空文件例外成立'] }] })
let emptyError = null
try { await opDef.execute({ spec: emptyPair.spec, taskName: 'true-empty' }, execFake(work)) } catch (caught) { emptyError = String(caught.message) }
check('G3-I 真正空文件例外工厂通过', emptyError, null)
const ambiguousPath = 'fixtures/ambiguous-anchor.txt'
g3EnsureSource(ambiguousPath, 'DUP\nDUP\n')
const ambiguousRecord = g3OperationRecord(ambiguousPath, '修改', { anchor: 'DUP', acceptance: 'DUP 结构唯一且行为成立' })
ambiguousRecord.points[0].location = 'L1-2'
ambiguousRecord.points[0].range = 'L1-2'
const ambiguousPair = g3OperationPair(ambiguousRecord)
const ambiguousOutcome = g3TextSourceFailure(ambiguousPair)
check('G3-K 反查首行命中重复锚点即成功回填范围两端', [ambiguousPair.diagnostics, ambiguousOutcome.stage, ambiguousOutcome.error, g3ModificationRows(ambiguousPair.plan)], [[], 'ok', '', ['- 修改位置：L1-2']])
const g3LineHitPath = 'fixtures/line-hits.txt'
g3EnsureSource(g3LineHitPath, 'repeat title\nababa ababa\nrepeat title\nunique heading\n')
const g3LineCache = createG3SourceResolver(pathContextForDir(work))
const g3LineEntry = g3LineCache.resolve(g3LineHitPath, { encoding: 'utf-8' })
checkTrue('G3-K 已授权条目先只保存元数据', g3LineEntry.exists === true && g3LineEntry.buffer === null)
const g3LineAbsolute = g3LineCache.resolve(join(work, g3LineHitPath), { encoding: 'utf-8' })
checkTrue('G3-K 同一合法源的绝对和相对核实独立缓存，同类别可复用', g3LineAbsolute.exists && g3LineAbsolute.path === g3LineEntry.path && g3LineAbsolute !== g3LineEntry && g3LineCache.resolve(g3LineHitPath, { encoding: 'UTF-8' }) === g3LineEntry && g3LineCache.resolve(join(work, g3LineHitPath), { encoding: 'utf-8' }) === g3LineAbsolute)
check('G3-K 严格修改位置保留 L 前缀', parseLocation(' L2-3 '), { start: 2, end: 3 })
check('G3-K 严格修改位置允许最大安全整数', parseLocation('L9007199254740991'), { start: Number.MAX_SAFE_INTEGER, end: Number.MAX_SAFE_INTEGER })
for (const range of ['2-3', 'L2-L3', '2-L3']) {
  check('G3-K 可选范围保留宽松格式 ' + range, parseAnchorRange(range), { start: 2, end: 3 })
  check('G3-K 严格修改位置不接受宽松格式 ' + range, parseLocation(range), null)
}
for (const range of ['L0', 'L01', 'L-1', 'L3-2', 'L9007199254740992']) {
  check('G3-K 两类范围都拒绝非法端点 ' + range, [parseLocation(range), parseAnchorRange(range)], [null, null])
}
check('G3-K Windows 路径键统一斜杠和大小写', pathKey('A\\B.txt', { platform: 'win32' }), 'a/b.txt')
check('G3-K 非 Windows 路径键保留大小写', pathKey('A\\B.txt', { platform: 'linux' }), 'A/B.txt')
for (const [location, reason] of [
  ['2', '修改位置格式无效'],
  ['L2-L3', '修改位置格式无效'],
  ['L3-2', '修改位置不是安全正整数区间'],
  ['L9007199254740992', '修改位置不是安全正整数区间'],
  ['L5', '修改位置超出源文件实际行数'],
]) {
  const fileRecords = [{ path: g3LineHitPath, operation: '修改', encoding: 'utf-8', points: [{ id: 'M1', modificationLocation: location, anchor: 'aba' }] }]
  let message = ''
  try { verifyG3PlanSources({ tasks: [{ fileRecords }] }, pathContextForDir(work)) } catch (error) { message = String(error.message) }
  checkTrue('G3-K 实际源核实保留修改位置诊断 ' + location, message.startsWith(reason + '：' + g3LineHitPath + '#M1'))
}
const g3LineLookupLabel = g3LineHitPath + '#M1'
for (const [label, anchor, range, wantLine, message] of [
  ['首行命中单行并回填两端', 'repeat title', 'L1-1', 'L1-1', ''],
  ['首行命中回填起止两端', 'repeat title', 'L1-3', 'L1-3', ''],
  ['范围内重复原文不改变首行回填', 'repeat title', 'L1-2', 'L1-2', ''],
  ['宽松单端范围仅文本层归一化为两端', 'repeat title', 'L3', 'L3-3', ''],
  ['宽松裸数字范围归一化为两端', 'repeat title', '3', 'L3-3', ''],
  ['宽松裸数字两端归一化', 'aba', '2-2', 'L2-2', ''],
  ['宽松右端带L归一化为两端', 'ababa', 'L2-L3', 'L2-3', ''],
  ['同一行重复锚点首行命中', 'aba', 'L2-2', 'L2-2', ''],
  ['首行无锚点但范围内后续行有原文', 'unique heading', 'L1-4', '', '锚点未找到：' + g3LineLookupLabel + '（修改范围首行 L1 行无该原文）'],
  ['修改范围缺失', 'repeat title', undefined, '', '修改范围缺失：' + g3LineLookupLabel],
  ['修改范围语法非法', 'repeat title', 'L3-2', '', '修改范围无效：' + g3LineLookupLabel + '（L3-2，文件共 4 行）'],
  ['修改范围越界', 'repeat title', 'L3-5', '', '修改范围无效：' + g3LineLookupLabel + '（L3-5，文件共 4 行）'],
]) {
  const point = { id: 'M1', anchor, range, location: '' }
  const errors = lookupG3Anchor(g3LineEntry, g3LineHitPath, point)
  checkTrue('G3-K 反查按首行·' + label, point.location === wantLine && (message === '' ? errors.length === 0 : errors.length === 1 && errors[0] === message))
}
const missFixturePath = 'fixtures/锚点未命中.txt'
const missPrefix = '锚点未找到：' + missFixturePath + '#M1'
for (const [label, lines, anchor, range] of [
  ['短行集合', ['c', 'a', 'ab', 'cab', 'ba', 'abcx', ''], 'abc!', 'L1-1'],
  ['代理项与超长行', ['', 'a', 'a🙂', 'ba', 'a🙂', 'a'.repeat(163), '🙂a', '', 'ba'], '🧪aγ', 'L1-1'],
  ['大文件两万行', Array.from({ length: 20000 }, () => 'a'.repeat(160)), 'NOT_PRESENT_锚点', 'L1-1'],
]) {
  const point = { id: 'M1', anchor, range, location: '' }
  const diagnostics = lookupG3Anchor({ exists: true, text: '预解码夹具', lines }, missFixturePath, point)
  check('G3-K 锚点未命中只报路径与点位·' + label, [point.location, diagnostics], ['', [missPrefix + '（修改范围首行 L1 行无该原文）']])
}
const g3LineSpec = g3OperationSpec(g3OperationRecord(g3LineHitPath, '修改', { anchor: 'aba' }))
g3LineSpec.tasks[0].files[0].points[0].range = 'L2-2'
check('G3-K spec 前置接受首行命中的两端范围', normalizeG3Spec(g3LineSpec).diagnostics, [])
for (const range of ['L41-43', '41-43']) {
  const spec = structuredClone(g3LineSpec)
  spec.tasks[0].files[0].points[0].range = range
  check('G3-K spec 前置接受两端宽松写法 ' + range, normalizeG3Spec(spec).diagnostics, [])
}
const g3LineSingleEndSpec = structuredClone(g3LineSpec)
g3LineSingleEndSpec.tasks[0].files[0].points[0].range = 'L41'
check('G3-K spec 前置单端范围要求写成起止两端', normalizeG3Spec(g3LineSingleEndSpec).diagnostics, ['spec.tasks[0].files[0].points[0].range：修改范围必须写成起止两端，如 L41-43 或 L41-41'])
const g3LineInvalidRangeSpec = structuredClone(g3LineSpec)
g3LineInvalidRangeSpec.tasks[0].files[0].points[0].range = 'L3-2'
const g3LineInvalidRangeDiagnostics = normalizeG3Spec(g3LineInvalidRangeSpec).diagnostics
check('G3-K spec 前置倒序诊断使用新文案且不回显原文', g3LineInvalidRangeDiagnostics, ['spec.tasks[0].files[0].points[0].range：行号范围必须写成起止两端，如 L41-43 或 L41-41'])
checkTrue('G3-K spec 前置倒序诊断不含「收到」与原值', g3LineInvalidRangeDiagnostics.every((text) => !text.includes('收到') && !text.includes('L3-2')))
const g3SpanPath = 'fixtures/range-span.txt'
g3EnsureSource(g3SpanPath, 'range span anchor\n' + 'body\n'.repeat(120))
const g3SpanSpec = g3OperationSpec(g3OperationRecord(g3SpanPath, '修改', { anchor: 'range span anchor' }))
g3SpanSpec.tasks[0].files[0].points[0].range = 'L1-120'
const g3SpanPair = g3SpecRender(g3SpanSpec)
check('G3-K 单点恰 120 行保留两端并通过真实源核实', [g3SpanPair.diagnostics, g3ModificationRows(g3SpanPair.plan), g3TextSourceFailure(g3SpanPair)], [[], ['- 修改位置：L1-120'], { stage: 'ok', error: '' }])
const g3OverSpanSpec = structuredClone(g3SpanSpec)
g3OverSpanSpec.tasks[0].files[0].points[0].range = 'L1-121'
const g3OverSpanDiagnostic = 'spec.tasks[0].files[0].points[0].range：单个修改点跨度不得超过 120 行，请拆成多个 M 点'
check('G3-K 单点 121 行只报跨度诊断', normalizeG3Spec(g3OverSpanSpec).diagnostics, [g3OverSpanDiagnostic])
const g3SpanAtomicBefore = opAtomic.length
let g3OverSpanError = ''
try { await opDef.execute({ spec: g3OverSpanSpec, taskName: 'range-span-over' }, execFake(work)) } catch (caught) { g3OverSpanError = String(caught.message) }
checkTrue('G3-K 121 行因跨度拒绝并且零正式提交', g3OverSpanError.startsWith('save_plan: spec 结构规范失败：\n- ' + g3OverSpanDiagnostic)
  && !g3OverSpanError.includes('越界') && opAtomic.length === g3SpanAtomicBefore)
for (const [label, rawValue, mutate, expected] of [
  ['operation', 'RAW-operation-echo', (spec, value) => { spec.tasks[0].files[0].operation = value; delete spec.tasks[0].files[0].encoding }, 'spec.tasks[0].files[0].operation：文件操作只能是 modify/create/delete/generate 之一'],
  ['reviewGroup', 'RAW-reviewGroup-echo', (spec, value) => { spec.checks[0].reviewGroup = value }, 'spec.checks[0].reviewGroup：验收组必须匹配 R1、R2 等正整数组名'],
  ['evidenceMode', 'RAW-evidenceMode-echo', (spec, value) => { spec.checks[0].evidenceMode = value }, 'spec.checks[0].evidenceMode：取证方式只能是 只读复核 或 执行取证'],
  ['task.group', 'RAW-task-group-echo', (spec, value) => { spec.tasks[0].group = value }, 'spec.tasks[0].group：执行组必须匹配 G1、G2 等正整数组名'],
  ['groups[].id', 'RAW-groups-id-echo', (spec, value) => { spec.groups = [{ id: value, reason: '接口与关联文件需同步修改' }] }, 'spec.groups[0].id：执行组必须匹配 G1、G2 等正整数组名'],
  ['dependsOn 非正整数', -7, (spec, value) => { spec.tasks[0].dependsOn = [value] }, 'spec.tasks[0].dependsOn[0]：必须是正整数任务 id'],
]) {
  const spec = structuredClone(g3LineSpec)
  mutate(spec, rawValue)
  const diagnostics = normalizeG3Spec(spec).diagnostics
  check('G3-K spec 前置' + label + '去回显后保留字段路径与要求', diagnostics, [expected])
  checkTrue('G3-K spec 前置' + label + '诊断不含「收到」与原始值', diagnostics.length === 1 && !diagnostics[0].includes('收到') && !diagnostics[0].includes(String(rawValue)))
}
let g3LineSaveError = ''
try { await opDef.execute({ spec: g3LineSpec }, execFake(work)) } catch (error) { g3LineSaveError = String(error.message) }
check('G3-K 首行命中真实工厂保存通过', g3LineSaveError, '')
const g3LinePair = g3SpecRender(g3LineSpec)
check('G3-K 同行重复锚点首行命中回填位置两端', g3ModificationRows(g3LinePair.plan), ['- 修改位置：L2-2'])
const g3LineSummary = validateSavePlanContract(g3LinePair.plan, g3LinePair.checklist).summary
let g3LineSameSnapshot = false
try { g3LineSameSnapshot = g3LineCache.verify(g3LineSummary).cache.values().next().value === g3LineEntry } catch {}
checkTrue('G3-K 同请求版本不变复用已解码源', g3LineSameSnapshot)
writeFileSync(join(work, g3LineHitPath), 'changed heading\nnew content\n')
let g3LineChangedError = ''
try { g3LineCache.verify(g3LineSummary) } catch (error) { g3LineChangedError = String(error.message) }
checkTrue('G3-K 源变化时终检不复用旧内容', g3LineChangedError.includes('修改范围首行不含定位锚点原文：' + g3LineHitPath + '#M1'))
const existenceSource = 'fixtures/existence-source.dat'
const existenceOutput = 'fixtures/existence-output.dat'
const absenceOutput = 'fixtures/existence-not-generated.dat'
const existenceDelete = 'fixtures/existence-delete.dat'
for (const path of [existenceSource, existenceOutput, existenceDelete]) {
  g3EnsureSource(path, 'binary fixture')
  writeFileSync(join(work, path), Buffer.from([0xff, 0, 1]))
}
const sourceContext = pathContextForDir(work)
const generationRecord = (output, source) => ({ path: output, operation: '生成', points: [{ generationSources: [source] }] })
const verifyRecords = (...fileRecords) => verifyG3PlanSources({ tasks: [{ fileRecords }] }, sourceContext)
const existenceState = verifyRecords(generationRecord(existenceOutput, existenceSource), generationRecord(absenceOutput, existenceSource), { path: existenceDelete, operation: '删除' })
checkTrue('G3-K 删除和生成纯存在分支无正文，并允许已有与未有产物', existenceState.cache.size === 4 && [...existenceState.cache.values()].every((entry) => entry.buffer === null && entry.lines === undefined))
let existingError = ''
try { verifyRecords({ path: existenceOutput, operation: '新建' }) } catch (error) { existingError = String(error.message) }
checkTrue('G3-K 新建已存在仍报原冲突', existingError.includes('新建目标已存在'))
let selfSourceError = ''
try { verifyRecords(generationRecord(existenceOutput, existenceOutput)) } catch (error) { selfSourceError = String(error.message) }
checkTrue('G3-K 共享生成核实拒绝来源与已存在产物同一实际目标', selfSourceError.includes('生成来源不得指向产物'))
const outOfBoundsPath = 'fixtures/out-of-bounds.txt'
g3EnsureSource(outOfBoundsPath, 'ONE\n')
const outOfBoundsRecord = g3OperationRecord(outOfBoundsPath, '修改', { anchor: 'ONE' })
outOfBoundsRecord.points[0].location = 'L1-1'
const outOfBoundsPair = g3OperationPair(outOfBoundsRecord)
checkG3TextSourceFailure('修改位置越界', g3TextSourceFailure(outOfBoundsPair, outOfBoundsPair.plan.replace('- 修改位置：L1-1', '- 修改位置：L2-2')), '超出源文件实际行数')
const missingSourcePath = 'fixtures/missing-source.txt'
await assertG3SourceFailure('修改源文件缺失', g3OperationPair({ path: missingSourcePath, role: 'main', operation: '修改', points: [g3Point('M1', missingSourcePath, '修改')] }), '目标文件不存在')
const fakeEmptyPath = 'fixtures/fake-empty.txt'
g3EnsureSource(fakeEmptyPath, 'EMPTY_FILE\\n')
const fakePair = g3OperationPair({ path: fakeEmptyPath, role: 'main', operation: '修改', points: [{ id: 'M1', location: '空文件', anchor: '空文件', action: '写入空文件内容', acceptance: '文件存在', expectations: ['拒绝假空'] }] })
await assertG3SourceFailure('假空标记源', fakePair, '空文件例外')
const badUtfPath = 'fixtures/bad-utf8.bin'
writeFileSync(join(work, badUtfPath), Uint8Array.from([0xc3, 0x28]))
const badUtfPair = g3OperationPair({ path: badUtfPath, role: 'main', operation: '修改', points: [g3Point('M1', badUtfPath, '修改')] })
await assertG3SourceFailure('非法UTF8源', badUtfPair, '源文件无法按 utf-8 解码')
const nulPath = 'fixtures/nul-source.txt'
writeFileSync(join(work, nulPath), Buffer.from('fixture ' + nulPath + '\u0000', 'utf8'))
const nulPair = g3OperationPair({ path: nulPath, role: 'main', operation: '修改', points: [g3Point('M1', nulPath, '修改')] })
await assertG3SourceFailure('NUL源', nulPair, 'NUL')
const nulNewPath = 'fixtures/nul-new' + String.fromCharCode(0) + '.txt'
const nulNewPair = g3OperationPair({ path: nulNewPath, role: 'main', operation: '新建', points: [g3Point('M1', nulNewPath, '新建')] })
checkTrue('G3-K NUL新建路径词法拒绝并指明控制字符', nulNewPair.diagnostics.some((text) => text.includes('拒绝包含控制字符的路径')) && validateSavePlanContract(nulNewPair.plan, nulNewPair.checklist).diagnostics.some((diagnostic) => diagnostic.message.includes('拒绝包含控制字符的路径')))
await assertG3SourceFailure('NUL新建目标', nulNewPair, 'spec.tasks[0].files[0].path：拒绝包含控制字符的路径')
// D1：spec 已报路径控制字符，真实工厂只保留该上层诊断；不再出现锚点或源核实的重复段，拒绝且零正式工件仍由断言助手取证。
let nulNewOnlySpecError = ''
try { await opDef.execute({ spec: nulNewPair.spec, taskName: 'nul-new-dedup-layer' }, execFake(work)) } catch (caught) { nulNewOnlySpecError = String(caught.message) }
checkTrue('G3-K NUL新建目标 仅保留spec控制字符告警且不含源核实失败或锚点反查失败', nulNewOnlySpecError.includes('save_plan: spec 结构规范失败：\n- spec.tasks[0].files[0].path：拒绝包含控制字符的路径') && nulNewOnlySpecError.split('拒绝包含控制字符的路径').length - 1 === 1 && !nulNewOnlySpecError.includes('源核实失败') && !nulNewOnlySpecError.includes('锚点反查失败'))
// 新建已存在、删除缺目标与真实越界均是工厂层分类，不用validator自比替代。
const existingNewPath = 'fixtures/existing-new.txt'
writeFileSync(join(work, existingNewPath), 'existing', 'utf8')
const existingNewPair = g3OperationPair({ path: existingNewPath, role: 'main', operation: '新建', points: [g3Point('M1', existingNewPath, '新建')] })
await assertG3SourceFailure('新建已存在目标', existingNewPair, '新建目标已存在')
// 草稿可修复性：锚点反查失败时草稿正文=渲染产物；按真实锚点修好后重新过合同校验必须可转 ok（转正路径成立）。
const g3FixablePath = 'fixtures/fixable-anchor.txt'
g3EnsureSource(g3FixablePath, ['FIXABLE_ANCHOR FIXABLE_ANCHOR', 'SECONDARY', 'SECONDARY', ''].join(String.fromCharCode(10)))
const g3FixablePair = g3OperationPair(g3OperationRecord(g3FixablePath, '修改', { anchor: 'FIXABLE_ANCHOR_TYPO' }))
const g3FixableReplace = []
const g3FixableFactory = createSaveToolFactories({
  savePlanDir: '.extra-plan',
  atomicCommit: () => {},
  atomicReplace: (...args) => { g3FixableReplace.push(args); return atomicReplaceRaw(...args) },
  getPathContext: () => pathDirContext(),
})
function pathDirContext() { return pathContextForDir(work) }
let g3FixableError = ''
try { await g3FixableFactory.defineSavePlan().execute({ spec: g3FixablePair.spec, taskName: 'fixable-anchor' }, execFake(work)) } catch (error) { g3FixableError = String(error.message) }
const g3FixableDraftFiles = g3FixableReplace.length === 1 && Array.isArray(g3FixableReplace[0][1]) ? g3FixableReplace[0][1] : []
const g3FixablePlanDraft = g3FixableDraftFiles.find((file) => String(file.name).startsWith('方案-'))
const g3FixableCheckDraft = g3FixableDraftFiles.find((file) => String(file.name).startsWith('验收-'))
const g3FixablePlanText = g3FixablePlanDraft === undefined ? '' : String(g3FixablePlanDraft.content)
const g3FixableCheckText = g3FixableCheckDraft === undefined ? '' : String(g3FixableCheckDraft.content)
// 待修区是 spec-draft 封装 JSON：解回后断言「反查失败不猜位置」——点里没有 location/modificationLocation 被填。
const g3FixableBase = g3FixablePlanDraft === undefined ? '' : String(g3FixablePlanDraft.name).slice('方案-'.length, -'.md_mid'.length)
const g3FixableDecoded = g3FixableBase === '' ? null : saveContractNamespace.readSpecDraftPair(g3FixableBase, g3FixablePlanText, g3FixableCheckText)
const g3FixableDecodedSpec = g3FixableDecoded === null || typeof g3FixableDecoded.json !== 'string' ? null : JSON.parse(g3FixableDecoded.json)
const g3FixableDecodedPoint = g3FixableDecodedSpec === null ? null : g3FixableDecodedSpec.tasks[0].files[0].points[0]
checkTrue('G3-K 新草稿反查失败时不猜位置', g3FixableError.includes('锚点未找到') && g3FixableDecodedSpec !== null && JSON.stringify(g3FixableDecodedSpec) === JSON.stringify(g3FixablePair.spec) && g3FixableDecodedPoint.anchor === 'FIXABLE_ANCHOR_TYPO' && g3FixableDecodedPoint.location === undefined && g3FixableDecodedPoint.modificationLocation === undefined && g3FixableCheckText.startsWith('<!-- extra-plan:spec-draft:checklist:') && !g3FixablePlanText.includes('- 修改位置：'))
const g3DraftDef = createPlanDraftToolFactories({ savePlanDir: '.extra-plan', atomicReplace: atomicReplaceRaw, atomicCommit: atomicCommitRaw }).defineEditPlanDraft()
const g3JustSavedDraft = join('.extra-plan', 'draft', g3FixablePlanDraft?.name ?? '')
const g3FixDraftEdits = (anchor) => [{ jsonPath: 'tasks[0].files[0].points[0].anchor', value: anchor }]
const g3StartLineMissDraft = await g3DraftDef.execute({ path: g3JustSavedDraft, edits: g3FixDraftEdits('SECONDARY') }, execFake(work))
const g3OneLineDraft = await g3DraftDef.execute({ path: g3JustSavedDraft, edits: g3FixDraftEdits('FIXABLE_ANCHOR') }, execFake(work))
checkTrue('G3-K 新草稿：范围首行不含锚点不转正，改锚点后转正', g3StartLineMissDraft.status === 'saved-with-errors' && g3StartLineMissDraft.error.includes('锚点未找到：' + g3FixablePath + '#M1（修改范围首行 L1 行无该原文）') && g3StartLineMissDraft.error.includes('按 jsonPath 修复') && g3OneLineDraft.status === 'promoted' && g3OneLineDraft.paths.every(existsSync) && !existsSync(join(work, g3JustSavedDraft)))
const missingDeletePath = 'fixtures/missing-delete.txt'
const missingDeletePair = g3OperationPair({ path: missingDeletePath, role: 'main', operation: '删除', points: [g3Point('M1', missingDeletePath, '删除')] })
await assertG3SourceFailure('删除缺目标', missingDeletePair, '目标文件不存在')
const escapePair = g3OperationPair({ path: '../outside.txt', role: 'main', operation: '修改', points: [g3Point('M1', '../outside.txt', '修改')] })
// 点段路径在规范层已按词法拒绝（早于锚点与源核实），真实工厂只保留 spec 告警，不再重复报锚点未找到。
await assertG3SourceFailure('最近父目录越界', escapePair, 'spec.tasks[0].files[0].path：拒绝点段路径')

// ── G3-EXT/G3-ENC：外部明确绝对路径与显式源编码的真实工厂专项回归 ──────────────
{
  const { createHash } = await import('node:crypto')
  const g3Sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex')
  const g3ExtRoot = makeWTemp('g3-ext-root')
  const g3ExtWorkspace = join(g3ExtRoot, 'workspace')
  const g3ExtOutside = join(g3ExtRoot, 'outside')
  mkdirSync(g3ExtWorkspace, { recursive: true })
  mkdirSync(g3ExtOutside, { recursive: true })
  const g3ExtEvents = { commits: 0, replaces: 0 }
  const g3ExtSavePlan = createSaveToolFactories({
    savePlanDir: '.extra-plan',
    atomicCommit: (...args) => { g3ExtEvents.commits += 1; return atomicCommitRaw(...args) },
    atomicReplace: (...args) => { g3ExtEvents.replaces += 1; return atomicReplaceRaw(...args) },
    getPathContext: (cwd) => pathContextForDir(cwd || g3ExtWorkspace),
  }).defineSavePlan()
  const g3ExtExec = (cwd = g3ExtWorkspace) => ({ agent: { session: { header: { cwd, id: 'g3-ext-exec' } } } })
  const g3ExtPlanDir = join(g3ExtWorkspace, '.extra-plan')
  const g3ExtFormalNames = () => existsSync(g3ExtPlanDir) ? readdirSync(g3ExtPlanDir).filter((name) => name.endsWith('.md')).sort() : []
  const g3ExtDraftNames = () => existsSync(join(g3ExtPlanDir, 'draft')) ? readdirSync(join(g3ExtPlanDir, 'draft')).sort() : []
  const g3ExtAttempt = async (taskName, spec) => {
    try { return { result: await g3ExtSavePlan.execute({ spec, taskName }, g3ExtExec()), error: '' } } catch (caught) { return { result: null, error: String(caught.message) } }
  }
  const g3ExtModifyRecord = (path, anchor, encoding) => {
    const record = { path, role: 'main', operation: '修改', points: [{ id: 'M1', location: 'L1-1', range: 'L1-1', anchor, action: '修改外部绝对路径目标', acceptance: '修改后的目标结构成立', expectations: ['声明编码下源锚点可核实'] }] }
    if (encoding !== undefined) record.encoding = encoding
    return record
  }

  // ① 四类操作与外部生成来源、外部工作目录：真实 save_plan 核实通过，正式工件只写工作区。
  const g3ExtModifyPath = join(g3ExtOutside, 'ext-modify.txt')
  writeFileSync(g3ExtModifyPath, '外部修改锚点\n第二行内容\n', 'utf8')
  const g3ExtModifyBytes = readFileSync(g3ExtModifyPath)
  const g3ExtModifySpec = g3OperationSpec(g3ExtModifyRecord(g3ExtModifyPath, '外部修改锚点'))
  const g3ExtModifyOutcome = await g3ExtAttempt('ext-modify', g3ExtModifySpec)
  const g3ExtModifyPaths = g3ExtModifyOutcome.result === null ? [] : g3ExtModifyOutcome.result.paths
  const g3ExtModifyPlanText = g3ExtModifyPaths.length === 2 && existsSync(g3ExtModifyPaths[0]) ? readFileSync(g3ExtModifyPaths[0], 'utf8') : ''
  const g3ExtModifyCheckText = g3ExtModifyPaths.length === 2 && existsSync(g3ExtModifyPaths[1]) ? readFileSync(g3ExtModifyPaths[1], 'utf8') : ''
  checkTrue('G3-EXT 外部绝对修改目标真实工厂核实通过并按声明编码渲染方案', g3ExtModifyOutcome.error === '' && g3ExtModifyPaths.length === 2 && g3ExtModifyPaths.every((path) => path.startsWith(g3ExtPlanDir) && existsSync(path)) && g3ExtModifyPlanText.includes('- 文件操作：修改\n- 源编码：utf-8\n- 修改点：M1') && g3ExtModifyPlanText.includes('- 修改位置：L1-1') && g3ExtModifyPlanText.includes(g3ExtModifyPath) && g3ExtModifyCheckText.includes(g3ExtModifyPath) && !g3ExtModifyCheckText.includes('源编码'))
  checkTrue('G3-EXT 外部修改源字节哈希前后不变', g3Sha256(readFileSync(g3ExtModifyPath)) === g3Sha256(g3ExtModifyBytes))

  const g3ExtCreatePath = join(g3ExtOutside, 'ext-created.txt')
  const g3ExtCreateSpec = g3OperationSpec({ path: g3ExtCreatePath, role: 'main', operation: '新建', points: [g3Point('M1', g3ExtCreatePath, '新建')] })
  const g3ExtCreateOutcome = await g3ExtAttempt('ext-create', g3ExtCreateSpec)
  const g3ExtCreatePaths = g3ExtCreateOutcome.result === null ? [] : g3ExtCreateOutcome.result.paths
  const g3ExtCreatePlanText = g3ExtCreatePaths.length === 2 && existsSync(g3ExtCreatePaths[0]) ? readFileSync(g3ExtCreatePaths[0], 'utf8') : ''
  const g3ExtCreateCheckText = g3ExtCreatePaths.length === 2 && existsSync(g3ExtCreatePaths[1]) ? readFileSync(g3ExtCreatePaths[1], 'utf8') : ''
  checkTrue('G3-EXT 外部绝对新建目标真实工厂核实不存在后通过且不在外部创建文件', g3ExtCreateOutcome.error === '' && g3ExtCreatePaths.length === 2 && g3ExtCreatePaths.every((path) => path.startsWith(g3ExtPlanDir) && existsSync(path)) && g3ExtCreatePlanText.includes('- 文件操作：新建') && g3ExtCreatePlanText.includes(g3ExtCreatePath) && !g3ExtCreatePlanText.includes('源编码') && !g3ExtCreateCheckText.includes('源编码') && !existsSync(g3ExtCreatePath))

  const g3ExtDeletePath = join(g3ExtOutside, 'ext-delete.txt')
  writeFileSync(g3ExtDeletePath, '待删除的外部文件内容\n', 'utf8')
  const g3ExtDeleteBytes = readFileSync(g3ExtDeletePath)
  const g3ExtDeleteSpec = g3OperationSpec({ path: g3ExtDeletePath, role: 'main', operation: '删除', points: [g3Point('M1', g3ExtDeletePath, '删除')] })
  const g3ExtDeleteOutcome = await g3ExtAttempt('ext-delete', g3ExtDeleteSpec)
  const g3ExtDeletePaths = g3ExtDeleteOutcome.result === null ? [] : g3ExtDeleteOutcome.result.paths
  const g3ExtDeletePlanText = g3ExtDeletePaths.length === 2 && existsSync(g3ExtDeletePaths[0]) ? readFileSync(g3ExtDeletePaths[0], 'utf8') : ''
  checkTrue('G3-EXT 外部绝对删除目标真实工厂核实存在后通过且不删除外部文件', g3ExtDeleteOutcome.error === '' && g3ExtDeletePaths.length === 2 && g3ExtDeletePaths.every((path) => path.startsWith(g3ExtPlanDir) && existsSync(path)) && g3ExtDeletePlanText.includes('- 文件操作：删除') && g3ExtDeletePlanText.includes(g3ExtDeletePath) && !g3ExtDeletePlanText.includes('源编码') && readFileSync(g3ExtDeletePath).equals(g3ExtDeleteBytes))

  const g3ExtSourcePath = join(g3ExtOutside, 'ext-generator-source.txt')
  writeFileSync(g3ExtSourcePath, 'generator source 中文\n', 'utf8')
  const g3ExtGeneratedPath = join(g3ExtOutside, 'ext-generated.txt')
  const g3ExtGenerateRecord = (target, source) => ({ path: target, role: 'main', operation: '生成', points: [{ id: 'M1', location: '', anchor: '', action: '按外部来源生成外部产物并描述产物', acceptance: '生成结果可追溯', expectations: ['外部来源存在'], sources: [source], commands: ['node generator.mjs'], outputs: ['外部生成产物'] }] })
  const g3ExtGenerateSpec = g3OperationSpec(g3ExtGenerateRecord(g3ExtGeneratedPath, g3ExtSourcePath))
  const g3ExtGenerateOutcome = await g3ExtAttempt('ext-generate', g3ExtGenerateSpec)
  const g3ExtGeneratePaths = g3ExtGenerateOutcome.result === null ? [] : g3ExtGenerateOutcome.result.paths
  const g3ExtGeneratePlanText = g3ExtGeneratePaths.length === 2 && existsSync(g3ExtGeneratePaths[0]) ? readFileSync(g3ExtGeneratePaths[0], 'utf8') : ''
  checkTrue('G3-EXT 外部绝对生成目标与外部生成来源真实工厂通过且产物可不存在', g3ExtGenerateOutcome.error === '' && g3ExtGeneratePaths.length === 2 && g3ExtGeneratePaths.every((path) => path.startsWith(g3ExtPlanDir) && existsSync(path)) && g3ExtGeneratePlanText.includes('- 文件操作：生成') && g3ExtGeneratePlanText.includes('- 生成来源：' + g3ExtSourcePath) && g3ExtGeneratePlanText.includes(g3ExtGeneratedPath) && !g3ExtGeneratePlanText.includes('源编码') && !existsSync(g3ExtGeneratedPath))
  const g3ExtGeneratedExistingPath = join(g3ExtOutside, 'ext-generated-existing.txt')
  writeFileSync(g3ExtGeneratedExistingPath, 'already generated\n', 'utf8')
  const g3ExtGeneratedExistingBytes = readFileSync(g3ExtGeneratedExistingPath)
  const g3ExtGenerateExistingOutcome = await g3ExtAttempt('ext-generate-existing', g3OperationSpec(g3ExtGenerateRecord(g3ExtGeneratedExistingPath, g3ExtSourcePath)))
  checkTrue('G3-EXT 外部绝对生成目标允许已存在且不改写已有产物', g3ExtGenerateExistingOutcome.error === '' && g3ExtGenerateExistingOutcome.result !== null && g3ExtGenerateExistingOutcome.result.paths.length === 2 && g3ExtGenerateExistingOutcome.result.paths.every((path) => path.startsWith(g3ExtPlanDir) && existsSync(path)) && readFileSync(g3ExtGeneratedExistingPath).equals(g3ExtGeneratedExistingBytes))

  const g3ExtWorkdirSpec = structuredClone(g3ExtModifySpec)
  g3ExtWorkdirSpec.checks[0].workdir = g3ExtOutside
  const g3ExtWorkdirOutcome = await g3ExtAttempt('ext-workdir', g3ExtWorkdirSpec)
  const g3ExtWorkdirPaths = g3ExtWorkdirOutcome.result === null ? [] : g3ExtWorkdirOutcome.result.paths
  const g3ExtWorkdirCheckText = g3ExtWorkdirPaths.length === 2 && existsSync(g3ExtWorkdirPaths[1]) ? readFileSync(g3ExtWorkdirPaths[1], 'utf8') : ''
  const g3ExtWorkdirContract = g3ExtWorkdirPaths.length === 2 && existsSync(g3ExtWorkdirPaths[0]) && existsSync(g3ExtWorkdirPaths[1]) ? validateSavePlanContract(readFileSync(g3ExtWorkdirPaths[0], 'utf8'), g3ExtWorkdirCheckText) : null
  checkTrue('G3-EXT 外部明确绝对工作目录在真实save_plan落盘往返通过', g3ExtWorkdirOutcome.error === '' && g3ExtWorkdirPaths.length === 2 && g3ExtWorkdirPaths.every((path) => path.startsWith(g3ExtPlanDir) && existsSync(path)) && g3ExtWorkdirCheckText.includes('- 工作目录：' + g3ExtOutside) && g3ExtWorkdirContract !== null && g3ExtWorkdirContract.ok === true && g3ExtWorkdirContract.summary.checks[0].workdir === g3ExtOutside)

  const g3ExtOutsideAfterPositive = g3TreeSnapshot(g3ExtOutside).sort()
  const g3ExtPositiveOutside = ['ext-delete.txt', 'ext-generated-existing.txt', 'ext-generator-source.txt', 'ext-modify.txt'].sort()
  const g3ExtExpectedOutside = ['enc-gb18030.txt', 'enc-mismatch-gbkbytes-as-utf8.txt', 'enc-mismatch-odd-utf16le.txt', 'enc-mismatch-utf16le-bom-as-gb18030.txt', 'enc-unsupported.txt', 'enc-utf16be-bom.txt', 'enc-utf16le-bom.txt', 'enc-windows-1252.txt', 'ext-delete.txt', 'ext-generated-existing.txt', 'ext-generator-source.txt', 'ext-modify.txt'].sort()
  check('G3-EXT 正例落盘前后外部目录只有原始夹具零新增工件', g3ExtOutsideAfterPositive, g3ExtPositiveOutside)
  checkTrue('G3-EXT 正例正式工件全部位于工作区savePlanDir且提交与工件数对应', g3ExtEvents.commits === 6 && g3ExtEvents.replaces === 0 && g3ExtFormalNames().length === 12 && g3ExtFormalNames().every((name) => name.endsWith('.md')))

  // ② 声明编码成功矩阵：UTF-16LE/BE 带 BOM、GB18030 无 BOM、windows-1252，源文件均在工作区之外。
  const g3Utf16LeBody = Buffer.from('外部编码LE锚点\n第二行\n', 'utf16le')
  const g3Utf16LeBytes = Buffer.concat([Buffer.from([0xFF, 0xFE]), g3Utf16LeBody])
  const g3Utf16BeBody = Buffer.from('外部编码BE锚点\n第二行\n', 'utf16le')
  g3Utf16BeBody.swap16()
  const g3Utf16BeBytes = Buffer.concat([Buffer.from([0xFE, 0xFF]), g3Utf16BeBody])
  const g3Gb18030Bytes = Buffer.from([0xD6, 0xD0, 0xCE, 0xC4, 0xC4, 0xDA, 0xC8, 0xDD, 0x0A])
  const g3Windows1252Bytes = Buffer.from([0x70, 0x72, 0x69, 0x63, 0x65, 0x20, 0x80, 0x20, 0x63, 0x61, 0x66, 0xE9, 0x0A])
  const g3EncPositiveCases = [
    ['UTF-16LE带BOM', 'enc-utf16le-bom.txt', g3Utf16LeBytes, '外部编码LE锚点', 'UTF-16LE', 'utf-16le'],
    ['UTF-16BE带BOM', 'enc-utf16be-bom.txt', g3Utf16BeBytes, '外部编码BE锚点', 'UTF-16BE', 'utf-16be'],
    ['GB18030无BOM', 'enc-gb18030.txt', g3Gb18030Bytes, '中文内容', 'GB18030', 'gb18030'],
    ['windows-1252', 'enc-windows-1252.txt', g3Windows1252Bytes, 'price € café', 'Windows-1252', 'windows-1252'],
  ]
  const g3EncPositiveResults = []
  for (const [label, fileName, bytes, anchor, declared, canonical] of g3EncPositiveCases) {
    const filePath = join(g3ExtOutside, fileName)
    writeFileSync(filePath, bytes)
    const beforeBuffer = readFileSync(filePath)
    const beforeHash = g3Sha256(beforeBuffer)
    const formalBefore = g3ExtFormalNames().length
    const commitsBefore = g3ExtEvents.commits
    const outcome = await g3ExtAttempt('enc-' + label, g3OperationSpec(g3ExtModifyRecord(filePath, anchor, declared)))
    const paths = outcome.result === null ? [] : outcome.result.paths
    const planText = paths.length === 2 && existsSync(paths[0]) ? readFileSync(paths[0], 'utf8') : ''
    const checkText = paths.length === 2 && existsSync(paths[1]) ? readFileSync(paths[1], 'utf8') : ''
    const afterBuffer = readFileSync(filePath)
    g3EncPositiveResults.push({
      label, canonical,
      error: outcome.error,
      pathsOk: paths.length === 2 && paths.every((path) => path.startsWith(g3ExtPlanDir) && existsSync(path)),
      sourceLine: planText.includes('- 文件操作：修改\n- 源编码：' + canonical + '\n- 修改点：M1'),
      locationLine: planText.includes('- 修改位置：L1-1'),
      checklistClean: checkText.length > 0 && !checkText.includes('源编码'),
      bytesUnchanged: beforeBuffer.equals(afterBuffer) && beforeHash === g3Sha256(afterBuffer),
      formalDelta: g3ExtFormalNames().length - formalBefore,
      commitDelta: g3ExtEvents.commits - commitsBefore,
    })
  }
  for (const item of g3EncPositiveResults) {
    checkTrue('G3-ENC ' + item.label + '声明编码真实工厂通过并输出规范源编码' + item.canonical, item.error === '' && item.pathsOk && item.sourceLine && item.locationLine && item.checklistClean && item.bytesUnchanged && item.formalDelta === 2 && item.commitDelta === 1)
  }

  // ③ 不支持标签：只给精确短文案，零正式工件，源字节不变，保留待修草稿。
  const g3EncUnsupportedPath = join(g3ExtOutside, 'enc-unsupported.txt')
  writeFileSync(g3EncUnsupportedPath, '普通 UTF-8 源内容\n', 'utf8')
  const g3EncUnsupportedBefore = readFileSync(g3EncUnsupportedPath)
  const g3EncUnsupportedResults = []
  for (const label of ['auto', 'AUTO', 'utf-32', 'cp936', 'invalid-label\r\nextra-diagnostic']) {
    const before = { formal: g3ExtFormalNames().length, commits: g3ExtEvents.commits, replaces: g3ExtEvents.replaces, drafts: g3ExtDraftNames().length }
    const spec = g3OperationSpec(g3ExtModifyRecord(g3EncUnsupportedPath, '普通 UTF-8 源内容', label))
    const diagnostics = normalizeG3Spec(spec).diagnostics
    const outcome = await g3ExtAttempt('unsupported-' + g3EncUnsupportedResults.length, spec)
    g3EncUnsupportedResults.push({
      label, diagnostics, error: outcome.error,
      formalDelta: g3ExtFormalNames().length - before.formal,
      commitDelta: g3ExtEvents.commits - before.commits,
      replaceDelta: g3ExtEvents.replaces - before.replaces,
      draftDelta: g3ExtDraftNames().length - before.drafts,
      draftExtensions: g3ExtDraftNames().slice(-2).every((name) => name.endsWith('.md_mid')),
    })
  }
  const unsupportedDiagnostic = 'spec.tasks[0].files[0].encoding：不支持的编码标签'
  check('G3-ENC 不支持标签在spec层统一一条精确诊断', g3EncUnsupportedResults.map((item) => item.diagnostics), g3EncUnsupportedResults.map(() => [unsupportedDiagnostic]))
  checkTrue('G3-ENC 不支持标签无回显、额外诊断行或可用值枚举', g3EncUnsupportedResults.every((item) => {
    const diagnosticLines = item.error.split('\n').filter((line) => line.startsWith('- '))
    return diagnosticLines.length === 1 && diagnosticLines[0] === '- ' + unsupportedDiagnostic && !item.error.includes('源核实失败') && !item.error.includes('锚点反查失败') && !item.error.includes(item.label) && !item.error.includes('extra-diagnostic') && ['gbk', 'gb18030', 'utf-16le', 'windows-1252', 'utf-8', '例如', '可用标签', '可用编码', '支持的编码有'].every((word) => !item.error.includes(word))
  }))
  checkTrue('G3-ENC 不支持标签零正式工件零提交只保留待修区md_mid', g3EncUnsupportedResults.every((item) => item.commitDelta === 0 && item.formalDelta === 0 && item.replaceDelta === 1 && item.draftDelta === 2 && item.draftExtensions) && readFileSync(g3EncUnsupportedPath).equals(g3EncUnsupportedBefore))

  // ③b 缺填 encoding：真实工厂只保留精确 spec 诊断，不追加源核实失败或空编码标签噪声。
  const g3EncMissingBefore = { formal: g3ExtFormalNames().length, commits: g3ExtEvents.commits, replaces: g3ExtEvents.replaces, drafts: g3ExtDraftNames().length }
  const g3EncMissingSpec = g3OperationSpec(g3ExtModifyRecord(g3EncUnsupportedPath, '普通 UTF-8 源内容', null))
  const g3EncMissingDiagnostics = normalizeG3Spec(g3EncMissingSpec).diagnostics
  const g3EncMissingOutcome = await g3ExtAttempt('missing-encoding', g3EncMissingSpec)
  const g3EncMissingDiagnosticLines = g3EncMissingOutcome.error.split('\n').filter((line) => line.startsWith('- '))
  check('G3-ENC 缺填encoding在spec层只报精确诊断', g3EncMissingDiagnostics, ['spec.tasks[0].files[0].encoding：修改操作必须填写 encoding'])
  checkTrue('G3-ENC 缺填encoding真实工厂只保留精确spec诊断且无源核实失败或空标签噪声', g3EncMissingOutcome.result === null && g3EncMissingOutcome.error.includes('spec.tasks[0].files[0].encoding：修改操作必须填写 encoding') && !g3EncMissingOutcome.error.includes('源核实失败') && !g3EncMissingOutcome.error.includes('锚点反查失败') && !g3EncMissingOutcome.error.includes('不支持的编码标签：') && g3EncMissingDiagnosticLines.length === 1 && g3EncMissingDiagnosticLines[0] === '- spec.tasks[0].files[0].encoding：修改操作必须填写 encoding')
  checkTrue('G3-ENC 缺填encoding零正式工件零提交只保留待修区md_mid且源字节不变', g3ExtEvents.commits === g3EncMissingBefore.commits && g3ExtFormalNames().length === g3EncMissingBefore.formal && g3ExtEvents.replaces === g3EncMissingBefore.replaces + 1 && g3ExtDraftNames().length === g3EncMissingBefore.drafts + 2 && g3ExtDraftNames().slice(-2).every((name) => name.endsWith('.md_mid')) && readFileSync(g3EncUnsupportedPath).equals(g3EncUnsupportedBefore))

  // ④ 错配编码：严格按声明解码失败，不回退 GB18030，不写入正式工件，源字节不变。
  const g3EncMismatchCases = [
    ['GBK字节声明utf-8', 'enc-mismatch-gbkbytes-as-utf8.txt', g3Gb18030Bytes, '中文内容', 'utf-8', 'utf-8'],
    ['奇数长度字节声明utf-16le', 'enc-mismatch-odd-utf16le.txt', Buffer.from('abcde', 'utf8'), 'abcde', 'utf-16le', 'utf-16le'],
    ['UTF-16LE带BOM字节声明gb18030', 'enc-mismatch-utf16le-bom-as-gb18030.txt', g3Utf16LeBytes, '外部编码LE锚点', 'gb18030', 'gb18030'],
  ]
  const g3EncMismatchResults = []
  for (const [label, fileName, bytes, anchor, declared, canonical] of g3EncMismatchCases) {
    const filePath = join(g3ExtOutside, fileName)
    writeFileSync(filePath, bytes)
    const beforeBuffer = readFileSync(filePath)
    const before = { formal: g3ExtFormalNames().length, commits: g3ExtEvents.commits, replaces: g3ExtEvents.replaces, drafts: g3ExtDraftNames().length }
    const spec = g3OperationSpec(g3ExtModifyRecord(filePath, anchor, declared))
    const diagnostics = normalizeG3Spec(spec).diagnostics
    const outcome = await g3ExtAttempt('mismatch-' + label, spec)
    const afterBuffer = readFileSync(filePath)
    g3EncMismatchResults.push({
      label, canonical, diagnostics, error: outcome.error, filePath,
      formalDelta: g3ExtFormalNames().length - before.formal,
      commitDelta: g3ExtEvents.commits - before.commits,
      replaceDelta: g3ExtEvents.replaces - before.replaces,
      draftDelta: g3ExtDraftNames().length - before.drafts,
      bytesUnchanged: beforeBuffer.equals(afterBuffer),
    })
  }
  check('G3-ENC 错配编码spec层标签合法可进入源核实', g3EncMismatchResults.map((item) => [item.label, item.diagnostics]), g3EncMismatchResults.map((item) => [item.label, []]))
  checkTrue('G3-ENC 错配编码按声明严格解码失败且文案精简不回退不枚举', g3EncMismatchResults.every((item) => item.error.includes('源文件无法按 ' + item.canonical + ' 解码：' + item.filePath) && !item.error.includes('合法 UTF-8') && !item.error.includes('TypeError') && !item.error.includes('encoded data was not valid') && !item.error.includes('fatal') && !item.error.includes('例如') && (item.canonical === 'gb18030' || !item.error.includes('gb18030'))))
  checkTrue('G3-ENC 合法声明但字节错配只在锚点反查上报解码错误且无源核实失败重复', g3EncMismatchResults.every((item) => {
    const reason = '源文件无法按 ' + item.canonical + ' 解码'
    return item.error.includes('save_plan: 锚点反查失败：') && item.error.includes('锚点未找到：' + item.filePath + '#M1（' + reason + '：' + item.filePath + '）') && item.error.split(reason).length - 1 === 1 && item.error.split('save_plan: 源核实失败').length - 1 === 0 && !item.error.includes('修改位置格式无效')
  }))
  checkTrue('G3-ENC 错配编码零正式工件零提交只保留待修区md_mid且源字节不变', g3EncMismatchResults.every((item) => item.commitDelta === 0 && item.formalDelta === 0 && item.replaceDelta === 1 && item.draftDelta === 2 && item.bytesUnchanged))

  // ⑤ 外部修改目标缺失或为目录仍拒绝；UNC、变量、URI、盘符相对与点段绝对路径仍拒。
  const g3ExtMissingPath = join(g3ExtOutside, 'ext-missing.txt')
  const g3ExtMissingOutcome = await g3ExtAttempt('ext-missing', g3OperationSpec(g3ExtModifyRecord(g3ExtMissingPath, '不存在的锚点')))
  const g3ExtDirectoryPath = join(g3ExtOutside, 'ext-directory')
  mkdirSync(g3ExtDirectoryPath, { recursive: true })
  const g3ExtDirectoryOutcome = await g3ExtAttempt('ext-directory', g3OperationSpec(g3ExtModifyRecord(g3ExtDirectoryPath, '不存在的锚点')))
  const g3ExtBadPathCases = [
    ['UNC', '\\\\fixture-server\\fixture-share\\a.js', '拒绝 UNC'],
    ['百分号变量', '%TEMP%\\g3-ext-var.txt', '拒绝环境变量字面量'],
    ['美元变量', '$HOME/g3-ext-var.txt', '拒绝环境变量字面量'],
    ['URI', 'file:///C:/outside/a.js', '拒绝 URI'],
    ['盘符相对', 'C:relative\\a.js', process.platform === 'win32' ? '拒绝盘符相对路径' : '拒绝 URI'],
    ['点段绝对路径', g3ExtOutside + sep + '..' + sep + 'outside-dot' + sep + 'a.js', '拒绝点段路径'],
  ]
  const g3ExtBadPathResults = []
  for (const [label, value, expectedMessage] of g3ExtBadPathCases) {
    const before = { formal: g3ExtFormalNames().length, commits: g3ExtEvents.commits }
    const spec = g3OperationSpec(g3ExtModifyRecord(value, '不存在的锚点'))
    const diagnostics = normalizeG3Spec(spec).diagnostics
    const outcome = await g3ExtAttempt('bad-path-' + label, spec)
    g3ExtBadPathResults.push({ label, expectedMessage, diagnostics, error: outcome.error, rejected: outcome.result === null, formalDelta: g3ExtFormalNames().length - before.formal, commitDelta: g3ExtEvents.commits - before.commits })
  }
  checkTrue('G3-EXT 外部修改目标缺失或为目录由真实工厂拒绝且零正式工件', g3ExtMissingOutcome.error.includes('目标文件不存在') && g3ExtDirectoryOutcome.error.includes('目标不是文件') && g3ExtMissingOutcome.result === null && g3ExtDirectoryOutcome.result === null && g3ExtEvents.commits === 6 + g3EncPositiveResults.length && g3ExtFormalNames().length === 6 * 2 + g3EncPositiveResults.length * 2 && !existsSync(g3ExtMissingPath))
  checkTrue('G3-EXT UNC/变量/URI/盘符相对/点段绝对路径在spec层与真实工厂均拒绝', g3ExtBadPathResults.every((item) => item.diagnostics.length === 1 && item.diagnostics[0].startsWith('spec.tasks[0].files[0].path：') && item.diagnostics[0].includes(item.expectedMessage) && item.error.includes(item.expectedMessage) && item.rejected === true && item.commitDelta === 0 && item.formalDelta === 0))
  check('G3-EXT 失败矩阵结束后正式工件数只随成功提交增长且外部目录无新增', [g3ExtEvents.commits, g3ExtFormalNames().length, g3TreeSnapshot(g3ExtOutside).filter((entry) => !entry.endsWith('/') && !g3ExtExpectedOutside.includes(entry) && !g3ExtExpectedOutside.includes(entry.replace(/\\/g, '/'))).sort()], [6 + g3EncPositiveResults.length, (6 + g3EncPositiveResults.length) * 2, []])
}

// ── G3-ENC-DRAFT：modify 草稿缺填、错配、不支持标签经 edit_plan_draft 补写或改正后转正 ──────────
{
  const { createHash } = await import('node:crypto')
  const g3RepairSha256 = (buffer) => createHash('sha256').update(buffer).digest('hex')
  const g3GbNoBomBytes = Buffer.from([0xD6, 0xD0, 0xCE, 0xC4, 0xC4, 0xDA, 0xC8, 0xDD, 0x0A])
  const g3RepairCases = [
    { label: '缺填', slug: 'missing', fileName: 'gbk-missing.txt', bytes: g3GbNoBomBytes, anchor: '中文内容', initial: null, editValue: 'gb18030', canonical: 'gb18030', firstMessage: '修改操作必须填写 encoding' },
    { label: '错填', slug: 'wrong', fileName: 'gbk-wrong.txt', bytes: g3GbNoBomBytes, anchor: '中文内容', initial: 'utf-8', editValue: 'GBK', canonical: 'gbk', firstMessage: '源文件无法按 utf-8 解码' },
    { label: '不支持标签', slug: 'unsupported', fileName: 'utf8-unsupported.txt', bytes: Buffer.from('UTF-8 编码锚点\n', 'utf8'), anchor: 'UTF-8 编码锚点', initial: 'invalid-encoding-label', editValue: 'UTF-8', canonical: 'utf-8', firstMessage: '不支持的编码标签' },
  ]
  for (const item of g3RepairCases) {
    const root = makeWTemp('g3-encoding-repair-' + item.slug)
    mkdirSync(join(root, 'fixtures'), { recursive: true })
    const relativePath = 'fixtures/' + item.fileName
    const filePath = join(root, relativePath)
    writeFileSync(filePath, item.bytes)
    const beforeBytes = readFileSync(filePath)
    const beforeHash = g3RepairSha256(beforeBytes)
    const record = { path: relativePath, role: 'main', operation: '修改', points: [{ id: 'M1', location: 'L1-1', range: 'L1-1', anchor: item.anchor, action: '按声明编码修改目标内容', acceptance: '修改后的编码内容可读', expectations: ['按声明编码严格解码'] }], encoding: item.initial === null ? null : item.initial }
    const spec = g3OperationSpec(record)
    const state = { commits: 0, replaces: 0 }
    const deps = {
      savePlanDir: '.extra-plan',
      getPathContext: () => pathContextForDir(root),
      atomicReplace: (...args) => { state.replaces += 1; return atomicReplaceRaw(...args) },
      atomicCommit: (...args) => { state.commits += 1; return atomicCommitRaw(...args) },
    }
    const repairDraftDef = createPlanDraftToolFactories(deps).defineEditPlanDraft()
    let firstError = ''
    try { await createSaveToolFactories(deps).defineSavePlan().execute({ spec, taskName: 'encoding-repair-' + item.label }, execFake(root)) } catch (caught) { firstError = String(caught.message) }
    const planDir = join(root, '.extra-plan')
    const draftDir = join(planDir, 'draft')
    const draftNames = existsSync(draftDir) ? readdirSync(draftDir).sort() : []
    const formalAfterFirst = existsSync(planDir) ? readdirSync(planDir).filter((name) => name.endsWith('.md')) : []
    const planDraftName = draftNames.find((name) => name.startsWith('方案-'))
    const checkDraftName = draftNames.find((name) => name.startsWith('验收-'))
    const planDraftPath = join(draftDir, planDraftName ?? '')
    const checkDraftPath = join(draftDir, checkDraftName ?? '')
    const draftPlanText = planDraftName === undefined ? '' : readFileSync(planDraftPath, 'utf8')
    const draftCheckText = checkDraftName === undefined ? '' : readFileSync(checkDraftPath, 'utf8')
    const draftBase = planDraftName === undefined ? '' : planDraftName.slice('方案-'.length, -'.md_mid'.length)
    const decodedDraft = draftBase === '' ? null : saveContractNamespace.readSpecDraftPair(draftBase, draftPlanText, draftCheckText)
    checkTrue('G3-ENC-DRAFT ' + item.label + ' 首次save_plan失败保留原spec成对草稿且零正式工件', firstError.includes(item.firstMessage) && state.commits === 0 && state.replaces === 1 && draftNames.length === 2 && planDraftName !== undefined && checkDraftName === '验收-' + draftBase + '.md_mid' && draftNames.every((name) => name.endsWith('.md_mid')) && formalAfterFirst.length === 0 && decodedDraft !== null && typeof decodedDraft.json === 'string' && JSON.stringify(JSON.parse(decodedDraft.json)) === JSON.stringify(spec))
    if (item.initial === null || item.slug === 'unsupported') {
      const firstDiagnosticLines = firstError.split('\n').filter((line) => line.startsWith('- '))
      checkTrue('G3-ENC-DRAFT ' + item.label + ' 首轮失败只报告对应字段且不回显非法值', !firstError.includes('源核实失败') && !firstError.includes('锚点反查失败') && firstDiagnosticLines.length === 1 && firstDiagnosticLines[0] === '- spec.tasks[0].files[0].encoding：' + item.firstMessage && firstError.includes('可用 edit_plan_draft 修改草稿') && (item.initial === null ? !firstError.includes('不支持的编码标签') : !firstError.includes(item.initial)))
    } else {
      checkTrue('G3-ENC-DRAFT ' + item.label + ' 合法声明但字节错配只在锚点反查上报解码失败且无源核实失败重复', firstError.includes('save_plan: 锚点反查失败：') && firstError.includes('锚点未找到：' + relativePath + '#M1（源文件无法按 utf-8 解码：' + relativePath + '）') && firstError.split('源文件无法按 utf-8 解码').length - 1 === 1 && firstError.split('save_plan: 源核实失败').length - 1 === 0 && !firstError.includes('修改位置格式无效'))
    }
    let editResult = null
    let editError = ''
    try { editResult = await repairDraftDef.execute({ path: join('.extra-plan', 'draft', planDraftName ?? ''), edits: [{ jsonPath: 'tasks[0].files[0].encoding', value: item.editValue }] }, execFake(root)) } catch (caught) { editError = String(caught.message) }
    const promoted = editResult !== null && editResult.status === 'promoted'
    const formalNames = existsSync(planDir) ? readdirSync(planDir).filter((name) => name.endsWith('.md')).sort() : []
    const promotedPlanPath = promoted ? join(planDir, formalNames.find((name) => name.startsWith('方案-')) ?? '') : ''
    const promotedCheckPath = promoted ? join(planDir, formalNames.find((name) => name.startsWith('验收-')) ?? '') : ''
    const promotedPlanText = promoted && existsSync(promotedPlanPath) ? readFileSync(promotedPlanPath, 'utf8') : ''
    const promotedCheckText = promoted && existsSync(promotedCheckPath) ? readFileSync(promotedCheckPath, 'utf8') : ''
    const afterBytes = readFileSync(filePath)
    checkTrue('G3-ENC-DRAFT ' + item.label + ' 经edit_plan_draft补写或改正encoding后promoted并写入规范源编码', editError === '' && promoted && Array.isArray(editResult.paths) && editResult.paths.length === 2 && editResult.paths.every((path) => existsSync(path)) && state.commits === 1 && state.replaces === 2 && formalNames.length === 2 && promotedPlanText.includes('- 文件操作：修改\n- 源编码：' + item.canonical + '\n- 修改点：M1') && promotedPlanText.includes('- 修改位置：L1-1') && !promotedCheckText.includes('源编码'))
    checkTrue('G3-ENC-DRAFT ' + item.label + ' 转正后草稿清理且源文件字节哈希前后不变', (existsSync(draftDir) ? readdirSync(draftDir).length : 0) === 0 && beforeBytes.equals(afterBytes) && beforeHash === g3RepairSha256(afterBytes))
  }
}

// ── G3-DEDUP：结构化账本的重复抑制与独立错误保留（只走真实 save_plan 工厂）───────────────
{
  const g3DedupLinkType = process.platform === 'win32' ? 'junction' : 'dir'
  const g3DedupOutside = join(dirname(work), 'g3-dedup-outside')
  const g3DedupOk = 'fixtures/g3-dedup-ok.txt'
  const g3DedupMissing = 'fixtures/g3-dedup-missing-modify.txt'
  const g3DedupMissingDelete = 'fixtures/g3-dedup-missing-delete.txt'
  const g3DedupGenMissing = 'fixtures/g3-dedup-gen-missing.txt'
  const g3DedupGenSource = 'fixtures/g3-dedup-gen-source.txt'
  const g3DedupProduct = 'fixtures/g3-dedup-gen-product.txt'
  mkdirSync(join(work, 'fixtures'), { recursive: true })
  mkdirSync(g3DedupOutside, { recursive: true })
  for (const missing of [g3DedupMissing, g3DedupMissingDelete, g3DedupGenMissing]) rmSync(join(work, missing), { force: true })
  writeFileSync(join(work, g3DedupOk), 'alpha\nbeta\n', 'utf8')
  writeFileSync(join(work, g3DedupGenSource), 'valid generator source\n', 'utf8')
  writeFileSync(join(work, g3DedupProduct), 'already generated\n', 'utf8')
  writeFileSync(join(g3DedupOutside, 'g3-dedup-outside-source.txt'), 'alpha\n', 'utf8')

  const g3DedupFile = (path, operation, over = {}) => {
    const point = { action: operation === 'modify' ? '调整去重回归夹具内容' : operation === 'create' ? '新建去重回归夹具' : operation === 'delete' ? '整文件删除，因为去重回归夹具替换；并清理全部引用和调用' : '运行生成命令产出归一去重夹具', acceptance: { location: '去重夹具的结构与行为成立', expectations: ['真实工厂的独立核实结果可复核'] } }
    if (operation === 'modify') {
      point.anchor = over.anchor === undefined ? 'alpha' : over.anchor
      point.range = over.range === undefined ? 'L1-1' : over.range
    }
    if (operation === 'generate') {
      point.generationSources = over.sources === undefined ? [] : over.sources
      point.generationCommand = 'node generator.mjs'
      point.generationOutputs = ['去重回归生成产物']
    }
    const file = { path, operation, points: [point] }
    if (operation === 'modify') file.encoding = over.encoding === undefined ? 'utf-8' : over.encoding
    return file
  }
  const g3DedupSpecFor = (files) => {
    const spec = {
      backupFolder: 'g3-dedup-backup-20261213233049',
      dispatchNote: 'G3-DEDUP 回归：用真实源文件与真实保存工厂核对上层提示和独立错误',
      reviewNote: '逐条核对重复对只保留上层提示、独立错误不吞以及跳过后继续核实',
      tasks: [{ title: 'G3去重回归任务', group: 'G1', expectations: ['重复诊断只在上层出现且独立错误不吞'], selfChecks: ['运行真实save_plan并核对错误段计数'], prohibitions: ['不得伪造弱化断言或跳过真实核实'], formalAcceptance: ['check-1'], files }],
      checks: [{ id: 'check-1', title: '去重与独立错误核对', reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['核对真实工厂返回的错误文本与失败分类'], evidence: ['错误段计数、独立错误原文和零正式提交可复核'] }],
    }
    if (files.length > 1) spec.groups = [{ id: 'G1', reason: '同一任务的关联文件必须与主文件共同核实并核对重复归属' }]
    return spec
  }
  let g3DedupSequence = 0
  const g3DedupRun = async (spec) => {
    g3DedupSequence += 1
    const beforeAtomic = opAtomic.length
    const beforeReplace = opReplace.length
    let error = ''
    try { await opDef.execute({ spec, taskName: 'g3-dedup-' + g3DedupSequence }, execFake(work)) } catch (caught) { error = String(caught.message) }
    const last = opReplace[opReplace.length - 1]
    const files = last !== undefined && Array.isArray(last[1]) ? last[1] : []
    return { diagnostics: normalizeG3Spec(spec).diagnostics, error, commits: opAtomic.length - beforeAtomic, replaces: opReplace.length - beforeReplace, drafts: files.map((file) => String(file.name)) }
  }
  const g3DedupHeaders = { spec: 'save_plan: spec 结构规范失败：', anchor: 'save_plan: 锚点反查失败：', source: 'save_plan: 源核实失败：' }
  const g3DedupSections = (result) => ({ spec: result.error.split(g3DedupHeaders.spec).length - 1, anchor: result.error.split(g3DedupHeaders.anchor).length - 1, source: result.error.split(g3DedupHeaders.source).length - 1 })
  const g3DedupRejected = (result) => result.error !== '' && result.commits === 0 && result.replaces === 1 && result.drafts.length === 2 && result.drafts.every((name) => name.endsWith('.md_mid')) && result.drafts.some((name) => name.startsWith('方案-')) && result.drafts.some((name) => name.startsWith('验收-')) && result.error.includes('可用 edit_plan_draft 修改草稿')
  const g3DedupDiagIs = (result, expected) => JSON.stringify(result.diagnostics) === JSON.stringify(expected)
  const g3DedupUnlink = (link) => {
    try {
      const stat = lstatSync(link)
      if (stat.isSymbolicLink()) unlinkSync(link)
      else if (process.platform === 'win32') rmdirSync(link)
    } catch {}
  }

  // D1：规范层已命中路径词法，真实 resolver 分别落入不同 path-policy 码；工厂只保留 spec，不下钻锚点或源核实。
  const g3DedupD1Cases = [
    ['环境变量', '%TEMP%/g3-dedup-env.txt', 'spec.tasks[0].files[0].path：拒绝环境变量字面量，请写明实际路径', 'VARIABLE_PATH'],
    ['点段越界', '../g3-dedup-outside.txt', 'spec.tasks[0].files[0].path：拒绝点段路径', 'ROOT_ESCAPE'],
    ['UNC', '//fixture-server/share/g3-dedup.txt', 'spec.tasks[0].files[0].path：拒绝 UNC/网络路径，必须是工作区相对路径或本机明确绝对路径', process.platform === 'win32' ? 'AMBIGUOUS_ABSOLUTE' : 'ROOT_ESCAPE'],
    ['控制字符', 'fixtures/g3-dedup-nul' + String.fromCharCode(0) + '.txt', 'spec.tasks[0].files[0].path：拒绝包含控制字符的路径', 'NUL_PATH'],
  ]
  const g3DedupRawCodes = g3DedupD1Cases.map((item) => {
    try { createG3SourceResolver(pathContextForDir(work)).resolve(item[1], { encoding: 'utf-8' }); return 'NO_ERROR' } catch (error) { return String(error.code || '') }
  })
  check('G3-DEDUP D1 前置取证：原始resolver对同根路径词法分别抛多种path-policy码', g3DedupRawCodes, g3DedupD1Cases.map((item) => item[3]))
  for (const [label, badPath, expectedDiagnostic] of g3DedupD1Cases) {
    const result = await g3DedupRun(g3DedupSpecFor([g3DedupFile(badPath, 'modify')]))
    const sections = g3DedupSections(result)
    checkTrue('G3-DEDUP D1 ' + label + ' 词法拒绝只保留spec且不重复报锚点或源核实', g3DedupDiagIs(result, [expectedDiagnostic]) && sections.spec === 1 && sections.anchor === 0 && sections.source === 0 && g3DedupRejected(result) && !result.error.includes('锚点未找到'))
  }

  // D2：modify 锚点语法诊断已由 spec 说明，只报 spec，不再反查或补报空 location。
  const g3DedupD2Cases = [
    ['缺锚点', { anchor: '' }, 'spec.tasks[0].files[0].points[0].anchor：modify 操作必须填写定位锚点（anchor）'],
    ['多行锚点', { anchor: 'alpha\nbeta' }, 'spec.tasks[0].files[0].points[0].anchor：定位锚点必须是单行原文'],
    ['占位锚点', { anchor: 'TODO' }, 'spec.tasks[0].files[0].points[0].anchor：定位锚点必须是去首尾空白后的非空单行原文片段，不得使用文件级或执行时查找占位；省略号与略、从略、略过同样属占位'],
  ]
  for (const [label, overrides, expectedDiagnostic] of g3DedupD2Cases) {
    const result = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupOk, 'modify', overrides)]))
    const sections = g3DedupSections(result)
    checkTrue('G3-DEDUP D2 ' + label + ' 锚点语法只保留spec且不反查或重复报源错误', g3DedupDiagIs(result, [expectedDiagnostic]) && sections.spec === 1 && sections.anchor === 0 && sections.source === 0 && g3DedupRejected(result) && !result.error.includes('锚点未找到'))
  }

  // D3：倒序是 spec 语法错误；越界是锚点错误，派生空位置不再单报。
  const g3DedupRangeSyntax = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupOk, 'modify', { range: 'L3-2' })]))
  checkTrue('G3-DEDUP D3 倒序范围语法只在spec报告且无锚点或源核实级联', g3DedupDiagIs(g3DedupRangeSyntax, ['spec.tasks[0].files[0].points[0].range：行号范围必须写成起止两端，如 L41-43 或 L41-41']) && g3DedupSections(g3DedupRangeSyntax).spec === 1 && g3DedupSections(g3DedupRangeSyntax).anchor === 0 && g3DedupSections(g3DedupRangeSyntax).source === 0 && g3DedupRejected(g3DedupRangeSyntax))
  const g3DedupRangeOob = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupOk, 'modify', { range: 'L1-L5' })]))
  checkTrue('G3-DEDUP D3 范围越界只报锚点、不报派生空位置', g3DedupDiagIs(g3DedupRangeOob, []) && g3DedupSections(g3DedupRangeOob).anchor === 1 && g3DedupSections(g3DedupRangeOob).source === 0 && g3DedupRangeOob.error.includes('修改范围无效：' + g3DedupOk + '#M1（L1-L5，文件共 2 行）') && !g3DedupRangeOob.error.includes('修改位置格式无效') && g3DedupRejected(g3DedupRangeOob))
  const g3DedupRangeOobAndCreate = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupOk, 'modify', { range: 'L1-L5' }), g3DedupFile(g3DedupProduct, 'create')]))
  checkTrue('G3-DEDUP D3 范围越界与后续独立新建错误同报', g3DedupSections(g3DedupRangeOobAndCreate).anchor === 1 && g3DedupSections(g3DedupRangeOobAndCreate).source === 1 && g3DedupRangeOobAndCreate.error.includes('修改范围无效：') && g3DedupRangeOobAndCreate.error.includes('新建目标已存在：' + g3DedupProduct) && !g3DedupRangeOobAndCreate.error.includes('修改位置格式无效') && g3DedupRejected(g3DedupRangeOobAndCreate))

  // D4：规范层同根重复路径只报 spec；规范未见重复但真实目标相同的相对/绝对/目录别名仍必须由源核实拒绝。
  const g3DedupDuplicateSame = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupOk, 'modify'), g3DedupFile(g3DedupOk, 'modify')]))
  checkTrue('G3-DEDUP D4 spec重复路径只保留同任务重复诊断且不重复报源核实同目标', g3DedupDiagIs(g3DedupDuplicateSame, ['spec.tasks[0].files[1].path：同一任务的主文件和关联文件不得重复']) && g3DedupSections(g3DedupDuplicateSame).spec === 1 && g3DedupSections(g3DedupDuplicateSame).anchor === 0 && g3DedupSections(g3DedupDuplicateSame).source === 0 && !g3DedupDuplicateSame.error.includes('多个文件记录指向同一真实目标') && g3DedupRejected(g3DedupDuplicateSame))
  const g3DedupDuplicateAbs = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupOk, 'modify'), g3DedupFile(join(work, g3DedupOk), 'modify')]))
  checkTrue('G3-DEDUP D4 相对与绝对路径同真实目标仍报源核实重复不吞', g3DedupDiagIs(g3DedupDuplicateAbs, []) && g3DedupSections(g3DedupDuplicateAbs).spec === 0 && g3DedupSections(g3DedupDuplicateAbs).anchor === 0 && g3DedupSections(g3DedupDuplicateAbs).source === 1 && g3DedupDuplicateAbs.error.includes('save_plan: 源核实失败：多个文件记录指向同一真实目标：' + g3DedupOk + ' 与 ') && g3DedupRejected(g3DedupDuplicateAbs))
  const g3DedupAliasInside = join(work, 'g3-dedup-alias-in')
  let g3DedupAliasInsideCreated = false
  let g3DedupAliasInsideError = null
  try { symlinkSync(join(work, 'fixtures'), g3DedupAliasInside, g3DedupLinkType); g3DedupAliasInsideCreated = true } catch (error) { g3DedupAliasInsideError = error }
  checkTrue('G3-DEDUP D4 真实目录别名夹具创建成功以进入同目标回归', g3DedupAliasInsideCreated)
  if (g3DedupAliasInsideCreated) {
    try {
      const g3DedupDuplicateAlias = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupOk, 'modify'), g3DedupFile('g3-dedup-alias-in/g3-dedup-ok.txt', 'modify')]))
      checkTrue('G3-DEDUP D4 相对路径与目录别名同真实目标仍报源核实重复不吞', g3DedupDiagIs(g3DedupDuplicateAlias, []) && g3DedupSections(g3DedupDuplicateAlias).spec === 0 && g3DedupSections(g3DedupDuplicateAlias).anchor === 0 && g3DedupSections(g3DedupDuplicateAlias).source === 1 && g3DedupDuplicateAlias.error.includes('save_plan: 源核实失败：多个文件记录指向同一真实目标：' + g3DedupOk + ' 与 g3-dedup-alias-in/g3-dedup-ok.txt') && g3DedupRejected(g3DedupDuplicateAlias))
      for (const operation of ['create', 'generate']) {
        const name = 'planned-' + operation + '.txt'
        const actual = join(work, 'fixtures', 'planned-dir', name)
        const alias = join(g3DedupAliasInside, 'planned-dir', name)
        const options = { sources: [g3DedupGenSource] }
        const repeated = await g3DedupRun(g3DedupSpecFor([g3DedupFile(actual, operation, options), g3DedupFile(alias, operation, options)]))
        const distinct = await g3DedupRun(g3DedupSpecFor([g3DedupFile(actual, operation, options), g3DedupFile(alias + '.other', operation, options)]))
        check('G3-DEDUP D4 绝对缺失产物按真实父目录判重 ' + operation, {
          repeated: repeated.error.includes('多个文件记录指向同一真实目标') ? 'duplicate' : repeated.error,
          rejected: g3DedupRejected(repeated), distinctError: distinct.error, commits: distinct.commits,
          noTargetWrites: !existsSync(actual) && !existsSync(alias + '.other'),
        }, { repeated: 'duplicate', rejected: true, distinctError: '', commits: 1, noTargetWrites: true })
      }
    } finally { g3DedupUnlink(g3DedupAliasInside) }
  } else {
    const detail = { scope: 'D4-alias-fixture', linkType: g3DedupLinkType, message: String(g3DedupAliasInsideError?.message ?? g3DedupAliasInsideError) }
    const legacy = 'G3-DEDUP-ERROR ' + JSON.stringify(detail)
    recordTestAnomaly('夹具异常', detail.scope, detail.message, { detail, legacy })
    console.error(legacy)
  }

  const workdirSpec = (workdir) => {
    const spec = g3DedupSpecFor([g3DedupFile(g3DedupOk, 'modify')])
    spec.checks[0].workdir = workdir
    return spec
  }
  mkdirSync(join(work, 'fixtures', 'Build$Cache'), { recursive: true })
  for (const workdir of ['.', 'fixtures', join(work, 'fixtures'), 'fixtures/Build$Cache', 'fixtures/future-directory']) {
    const result = await g3DedupRun(workdirSpec(workdir))
    checkTrue('G3-WORKDIR 现有或可安全预声明的目录可保存 ' + workdir, result.error === '' && result.commits === 1 && result.replaces === 0 && !existsSync(join(work, 'fixtures/future-directory')))
  }
  for (const workdir of [g3DedupOk, join(work, g3DedupOk)]) {
    const result = await g3DedupRun(workdirSpec(workdir))
    checkTrue('G3-WORKDIR 普通文件不是工作目录 ' + workdir, result.error.includes('spec.checks[0].workdir：') && result.error.includes('目标不是目录') && g3DedupRejected(result))
    if (workdir === g3DedupOk) continue
    const draftName = result.drafts.find((name) => name.startsWith('方案-'))
    const draftDef = createPlanDraftToolFactories({ savePlanDir: '.extra-plan', atomicCommit: atomicCommitRaw, atomicReplace: atomicReplaceRaw }).defineEditPlanDraft()
    const draftArgs = { path: join('.extra-plan', 'draft', draftName ?? ''), edits: [] }
    const rechecked = await draftDef.execute(draftArgs, execFake(work))
    checkTrue('G3-WORKDIR 只复验拒绝普通文件且保留草稿', rechecked.status === 'not-saved' && rechecked.error.includes('spec.checks[0].workdir：') && rechecked.error.includes('目标不是目录') && draftName !== undefined && existsSync(join(work, draftArgs.path)))
    const fixed = await draftDef.execute({ ...draftArgs, edits: [{ jsonPath: 'checks[0].workdir', value: 'fixtures' }] }, execFake(work))
    checkTrue('G3-WORKDIR 修正目录后成对转正并保留原文本', fixed.status === 'promoted' && fixed.paths.length === 2 && fixed.paths.every((file) => existsSync(file)) && readFileSync(fixed.paths[1], 'utf8').includes('- 工作目录：fixtures'))
  }
  const duplicated = workdirSpec('fixtures')
  duplicated.checks.push({ ...duplicated.checks[0], id: 'check-2', workdir: join(work, 'fixtures') })
  duplicated.tasks[0].formalAcceptance.push('check-2')
  const repeatedWorkdir = await g3DedupRun(duplicated)
  checkTrue('G3-WORKDIR 等价相对绝对目录拒绝重复检查 ID', repeatedWorkdir.error.includes('spec.checks[1].checks：不同检查 ID 不得重复') && g3DedupRejected(repeatedWorkdir))
  duplicated.checks[1].evidenceMode = '执行取证'
  const differentEvidence = await g3DedupRun(duplicated)
  checkTrue('G3-WORKDIR 相同目录的不同取证方式仍是不同签名', differentEvidence.error === '' && differentEvidence.commits === 1)

  // D5：生成来源词法只报 spec；同一生成点位的独立缺失来源仍逐一核实并报生成来源文件不存在。
  const g3DedupGenLexicalDiag = 'spec.tasks[0].files[0].points[0].generationSources[0]：拒绝环境变量字面量，请写明实际路径'
  const g3DedupGenLexicalOnly = await g3DedupRun(g3DedupSpecFor([g3DedupFile('fixtures/g3-dedup-gen-lexonly.txt', 'generate', { sources: ['%TEMP%/g3-dedup-source.txt'] })]))
  checkTrue('G3-DEDUP D5 生成来源仅词法非法只保留spec且源核实不重复报该来源', g3DedupDiagIs(g3DedupGenLexicalOnly, [g3DedupGenLexicalDiag]) && g3DedupSections(g3DedupGenLexicalOnly).spec === 1 && g3DedupSections(g3DedupGenLexicalOnly).anchor === 0 && g3DedupSections(g3DedupGenLexicalOnly).source === 0 && !g3DedupGenLexicalOnly.error.includes('生成来源文件不存在') && g3DedupRejected(g3DedupGenLexicalOnly))
  const g3DedupGenLexicalMissing = await g3DedupRun(g3DedupSpecFor([g3DedupFile('fixtures/g3-dedup-gen-lexmix.txt', 'generate', { sources: ['%TEMP%/g3-dedup-source.txt', g3DedupGenMissing] })]))
  checkTrue('G3-DEDUP D5 生成来源词法非法后独立缺失仍报生成来源文件不存在', g3DedupDiagIs(g3DedupGenLexicalMissing, [g3DedupGenLexicalDiag]) && g3DedupSections(g3DedupGenLexicalMissing).spec === 1 && g3DedupSections(g3DedupGenLexicalMissing).anchor === 0 && g3DedupSections(g3DedupGenLexicalMissing).source === 1 && g3DedupGenLexicalMissing.error.includes('save_plan: 源核实失败：生成来源文件不存在：' + g3DedupGenMissing) && g3DedupGenLexicalMissing.error.split('生成来源文件不存在：').length - 1 === 1 && g3DedupRejected(g3DedupGenLexicalMissing))

  // D6/D6b：产物存在时生成来源指向自身只在 spec 报；该来源被抑制后，相邻的独立缺失来源仍报。产物缺失的同形场景在跳过后续核实用例中覆盖。
  const g3DedupGenSelfDiag = 'spec.tasks[0].files[0].points[0].generationSources[0]：生成来源不得指向自身'
  const g3DedupGenSelfOnly = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupProduct, 'generate', { sources: [g3DedupProduct] })]))
  checkTrue('G3-DEDUP D6 产物存在时仅自来源只保留spec且不重复报源核实', g3DedupDiagIs(g3DedupGenSelfOnly, [g3DedupGenSelfDiag]) && g3DedupSections(g3DedupGenSelfOnly).spec === 1 && g3DedupSections(g3DedupGenSelfOnly).anchor === 0 && g3DedupSections(g3DedupGenSelfOnly).source === 0 && !g3DedupGenSelfOnly.error.includes('生成来源文件不存在') && g3DedupRejected(g3DedupGenSelfOnly))
  const g3DedupGenSelfThenMissing = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupProduct, 'generate', { sources: [g3DedupProduct, g3DedupGenMissing] })]))
  checkTrue('G3-DEDUP D6b 产物存在时自来源被抑制后独立缺失仍报生成来源文件不存在', g3DedupDiagIs(g3DedupGenSelfThenMissing, [g3DedupGenSelfDiag]) && g3DedupSections(g3DedupGenSelfThenMissing).spec === 1 && g3DedupSections(g3DedupGenSelfThenMissing).anchor === 0 && g3DedupSections(g3DedupGenSelfThenMissing).source === 1 && g3DedupGenSelfThenMissing.error.includes('save_plan: 源核实失败：生成来源文件不存在：' + g3DedupGenMissing) && g3DedupGenSelfThenMissing.error.split('生成来源文件不存在：').length - 1 === 1 && !g3DedupGenSelfThenMissing.error.includes('生成来源文件不存在：' + g3DedupProduct) && g3DedupRejected(g3DedupGenSelfThenMissing))

  // D7：目标本身是目录或真实路径越出工作区，只由锚点层报路径策略失败；源核实不重复同一目标错误。
  const g3DedupDir = 'fixtures/g3-dedup-dir'
  mkdirSync(join(work, g3DedupDir), { recursive: true })
  const g3DedupDirectory = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupDir, 'modify')]))
  checkTrue('G3-DEDUP D7 目录目标只报锚点路径策略失败且无源核实重复', g3DedupDiagIs(g3DedupDirectory, []) && g3DedupSections(g3DedupDirectory).spec === 0 && g3DedupSections(g3DedupDirectory).anchor === 1 && g3DedupSections(g3DedupDirectory).source === 0 && g3DedupDirectory.error.includes('锚点未找到：' + g3DedupDir + '（无法读取目标路径：') && g3DedupDirectory.error.includes('[path-policy:TARGET_TYPE]') && g3DedupDirectory.error.includes('目标不是文件') && !g3DedupDirectory.error.includes('save_plan: 源核实失败') && g3DedupRejected(g3DedupDirectory))
  const g3DedupOutsideLink = join(work, 'g3-dedup-escape-out')
  let g3DedupOutsideCreated = false
  let g3DedupOutsideError = null
  try { symlinkSync(g3DedupOutside, g3DedupOutsideLink, g3DedupLinkType); g3DedupOutsideCreated = true } catch (error) { g3DedupOutsideError = error }
  checkTrue('G3-DEDUP D7 真实路径越界目录别名夹具创建成功以进入边界回归', g3DedupOutsideCreated)
  if (g3DedupOutsideCreated) {
    try {
      const g3DedupEscapePath = 'g3-dedup-escape-out/g3-dedup-outside-source.txt'
      const g3DedupEscape = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupEscapePath, 'modify')]))
      checkTrue('G3-DEDUP D7 目录别名真实路径逃逸只报锚点策略失败且无源核实重复', g3DedupDiagIs(g3DedupEscape, []) && g3DedupSections(g3DedupEscape).spec === 0 && g3DedupSections(g3DedupEscape).anchor === 1 && g3DedupSections(g3DedupEscape).source === 0 && g3DedupEscape.error.includes('锚点未找到：' + g3DedupEscapePath + '（无法读取目标路径：') && g3DedupEscape.error.includes('[path-policy:REALPATH_ESCAPE]') && !g3DedupEscape.error.includes('save_plan: 源核实失败') && g3DedupRejected(g3DedupEscape))
    } finally { g3DedupUnlink(g3DedupOutsideLink) }
  } else {
    console.error('G3-DEDUP-ERROR ' + JSON.stringify({ scope: 'D7-alias-fixture', linkType: g3DedupLinkType, message: String(g3DedupOutsideError?.message ?? g3DedupOutsideError) }))
  }
  rmSync(g3DedupOutside, { recursive: true, force: true })

  // D8：修改目标缺失只报锚点；删除缺目标没有锚点层，仍是独立源核实失败。
  const g3DedupModifyMissing = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupMissing, 'modify')]))
  checkTrue('G3-DEDUP D8 修改目标缺失只报锚点且不重复报源核实缺失', g3DedupDiagIs(g3DedupModifyMissing, []) && g3DedupSections(g3DedupModifyMissing).spec === 0 && g3DedupSections(g3DedupModifyMissing).anchor === 1 && g3DedupSections(g3DedupModifyMissing).source === 0 && g3DedupModifyMissing.error.includes('锚点未找到：' + g3DedupMissing + '#M1（目标文件不存在，无法反查行号）') && !g3DedupModifyMissing.error.includes('save_plan: 源核实失败') && g3DedupRejected(g3DedupModifyMissing))
  const g3DedupDeleteMissing = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupMissingDelete, 'delete')]))
  checkTrue('G3-DEDUP D8 删除缺目标不误抑制仍报源核实目标文件不存在', g3DedupDiagIs(g3DedupDeleteMissing, []) && g3DedupSections(g3DedupDeleteMissing).spec === 0 && g3DedupSections(g3DedupDeleteMissing).anchor === 0 && g3DedupSections(g3DedupDeleteMissing).source === 1 && g3DedupDeleteMissing.error.includes('save_plan: 源核实失败：目标文件不存在：' + g3DedupMissingDelete) && g3DedupRejected(g3DedupDeleteMissing))
  for (const encoding of [undefined, 'invalid-encoding-label']) {
    const file = g3DedupFile(g3DedupMissing, 'modify', { encoding })
    if (encoding === undefined) delete file.encoding
    const result = await g3DedupRun(g3DedupSpecFor([file]))
    const reason = encoding === undefined ? '修改操作必须填写 encoding' : '不支持的编码标签'
    checkTrue('G3-DEDUP D8 缺目标仍同轮报告 ' + reason, g3DedupDiagIs(result, ['spec.tasks[0].files[0].encoding：' + reason]) && g3DedupSections(result).spec === 1 && g3DedupSections(result).anchor === 0 && g3DedupSections(result).source === 1 && result.error.split('目标文件不存在：' + g3DedupMissing).length === 2 && g3DedupRejected(result))
  }

  // D9/D10：声明编码下的解码失败与正文 NUL 只在锚点反查报一次，源核实不重复同一文本加载错误。
  const g3DedupBadUtf = 'fixtures/g3-dedup-bad-utf8.bin'
  writeFileSync(join(work, g3DedupBadUtf), Uint8Array.from([0xc3, 0x28]))
  const g3DedupDecode = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupBadUtf, 'modify')]))
  const g3DedupDecodeReason = '源文件无法按 utf-8 解码：' + g3DedupBadUtf
  checkTrue('G3-DEDUP D9 修改源解码失败只在锚点报一次且不重复报源核实', g3DedupDiagIs(g3DedupDecode, []) && g3DedupSections(g3DedupDecode).spec === 0 && g3DedupSections(g3DedupDecode).anchor === 1 && g3DedupSections(g3DedupDecode).source === 0 && g3DedupDecode.error.includes('锚点未找到：' + g3DedupBadUtf + '#M1（' + g3DedupDecodeReason + '）') && g3DedupDecode.error.split(g3DedupDecodeReason).length - 1 === 1 && !g3DedupDecode.error.includes('save_plan: 源核实失败') && !g3DedupDecode.error.includes('修改位置格式无效') && g3DedupRejected(g3DedupDecode))
  const g3DedupNul = 'fixtures/g3-dedup-nul-content.txt'
  writeFileSync(join(work, g3DedupNul), Buffer.from('alpha' + String.fromCharCode(0) + 'tail\n', 'utf8'))
  const g3DedupNulResult = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupNul, 'modify')]))
  const g3DedupNulReason = '源文件包含 NUL：' + g3DedupNul
  checkTrue('G3-DEDUP D10 修改源内容含NUL只在锚点报一次且不重复报源核实', g3DedupDiagIs(g3DedupNulResult, []) && g3DedupSections(g3DedupNulResult).spec === 0 && g3DedupSections(g3DedupNulResult).anchor === 1 && g3DedupSections(g3DedupNulResult).source === 0 && g3DedupNulResult.error.includes('锚点未找到：' + g3DedupNul + '#M1（' + g3DedupNulReason + '）') && g3DedupNulResult.error.split(g3DedupNulReason).length - 1 === 1 && !g3DedupNulResult.error.includes('save_plan: 源核实失败') && !g3DedupNulResult.error.includes('修改位置格式无效') && g3DedupRejected(g3DedupNulResult))

  // D11：锚点未命中仍触发级联抑制；首行重复原文按新口径命中并成功保存。
  const g3DedupAnchorMiss = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupOk, 'modify', { anchor: 'MISSING_ANCHOR' })]))
  checkTrue('G3-DEDUP D11 锚点未找到仍抑制源核实位置格式重复且保留锚点诊断', g3DedupDiagIs(g3DedupAnchorMiss, []) && g3DedupSections(g3DedupAnchorMiss).spec === 0 && g3DedupSections(g3DedupAnchorMiss).anchor === 1 && g3DedupSections(g3DedupAnchorMiss).source === 0 && g3DedupAnchorMiss.error.includes('锚点未找到：' + g3DedupOk + '#M1') && !g3DedupAnchorMiss.error.includes('修改位置格式无效') && g3DedupRejected(g3DedupAnchorMiss))
  const g3DedupMulti = 'fixtures/g3-dedup-multi.txt'
  writeFileSync(join(work, g3DedupMulti), 'dup\ndup\n', 'utf8')
  const g3DedupFirstLineHit = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupMulti, 'modify', { anchor: 'dup' })]))
  checkTrue('G3-DEDUP D11 重复锚点首行命中即按默认范围成功保存', g3DedupDiagIs(g3DedupFirstLineHit, []) && g3DedupFirstLineHit.error === '' && g3DedupFirstLineHit.commits === 1 && g3DedupFirstLineHit.replaces === 0)

  // D12：非 modify 的路径词法错误由 spec 说明后，新建/删除/生成均不补报锚点或源核实目标错误。
  for (const [label, operation, badPath, over] of [
    ['新建', 'create', '../g3-dedup-new-outside.txt', {}],
    ['删除', 'delete', '../g3-dedup-delete-outside.txt', {}],
    ['生成', 'generate', '../g3-dedup-gen-outside.txt', { sources: [g3DedupGenSource] }],
  ]) {
    const result = await g3DedupRun(g3DedupSpecFor([g3DedupFile(badPath, operation, over)]))
    const sections = g3DedupSections(result)
    checkTrue('G3-DEDUP D12 ' + label + '路径词法只保留spec且不补报锚点或源核实', g3DedupDiagIs(result, ['spec.tasks[0].files[0].path：拒绝点段路径']) && sections.spec === 1 && sections.anchor === 0 && sections.source === 0 && g3DedupRejected(result) && !result.error.includes('锚点未找到') && !result.error.includes('生成来源文件不存在'))
  }

  // 跳过后继续核实：被抑制记录之后的独立记录、被抑制重复记录自身的操作、被抑制自来源之后的次来源都继续检查。
  const g3DedupAfterMissing = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupMissing, 'modify'), g3DedupFile(g3DedupProduct, 'create')]))
  checkTrue('G3-DEDUP 跳过后续核实·前modify缺目标被抑制后create已存在仍报', g3DedupDiagIs(g3DedupAfterMissing, []) && g3DedupSections(g3DedupAfterMissing).spec === 0 && g3DedupSections(g3DedupAfterMissing).anchor === 1 && g3DedupSections(g3DedupAfterMissing).source === 1 && g3DedupAfterMissing.error.includes('锚点未找到：' + g3DedupMissing + '#M1（目标文件不存在，无法反查行号）') && g3DedupAfterMissing.error.includes('save_plan: 源核实失败：新建目标已存在：' + g3DedupProduct) && g3DedupAfterMissing.error.split('新建目标已存在：').length - 1 === 1 && g3DedupRejected(g3DedupAfterMissing))
  const g3DedupAfterDuplicate = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupProduct, 'modify', { anchor: 'already' }), g3DedupFile(g3DedupProduct, 'create')]))
  checkTrue('G3-DEDUP 跳过后续核实·重复第二条create已存在仍报新建目标已存在且不报同目标重复', g3DedupDiagIs(g3DedupAfterDuplicate, ['spec.tasks[0].files[1].path：同一任务的主文件和关联文件不得重复']) && g3DedupSections(g3DedupAfterDuplicate).spec === 1 && g3DedupSections(g3DedupAfterDuplicate).anchor === 0 && g3DedupSections(g3DedupAfterDuplicate).source === 1 && g3DedupAfterDuplicate.error.includes('save_plan: 源核实失败：新建目标已存在：' + g3DedupProduct) && !g3DedupAfterDuplicate.error.includes('多个文件记录指向同一真实目标') && g3DedupAfterDuplicate.error.split('新建目标已存在：').length - 1 === 1 && g3DedupRejected(g3DedupAfterDuplicate))
  const g3DedupGenSkipTarget = 'fixtures/g3-dedup-gen-missing-skip.txt'
  const g3DedupAfterSelf = await g3DedupRun(g3DedupSpecFor([g3DedupFile(g3DedupGenSkipTarget, 'generate', { sources: [g3DedupGenSkipTarget, g3DedupGenMissing] })]))
  checkTrue('G3-DEDUP 跳过后续核实·产物缺失时generate首来源自指被抑制后次来源缺失仍报', g3DedupDiagIs(g3DedupAfterSelf, ['spec.tasks[0].files[0].points[0].generationSources[0]：生成来源不得指向自身']) && g3DedupSections(g3DedupAfterSelf).spec === 1 && g3DedupSections(g3DedupAfterSelf).anchor === 0 && g3DedupSections(g3DedupAfterSelf).source === 1 && g3DedupAfterSelf.error.includes('save_plan: 源核实失败：生成来源文件不存在：' + g3DedupGenMissing) && g3DedupAfterSelf.error.split('生成来源文件不存在：').length - 1 === 1 && !g3DedupAfterSelf.error.includes('生成来源文件不存在：' + g3DedupGenSkipTarget) && g3DedupRejected(g3DedupAfterSelf))
}
const aliasLinkType = process.platform === 'win32' ? 'junction' : 'dir'
const aliasCaseRoot = join(work, 'alias-case')
const subjectWorkspace = join(aliasCaseRoot, 'workspace')
const outsideWorkspace = join(aliasCaseRoot, 'outside')
const actualWorkspace = join(subjectWorkspace, 'actual')
const aliasInside = join(subjectWorkspace, 'alias-internal')
const aliasOutside = join(subjectWorkspace, 'alias-outside')
mkdirSync(subjectWorkspace, { recursive: true })
mkdirSync(actualWorkspace, { recursive: true })
mkdirSync(outsideWorkspace, { recursive: true })
writeFileSync(join(actualWorkspace, 'source.txt'), ['shared source'].join(String.fromCharCode(10)) + String.fromCharCode(10), 'utf8')
writeFileSync(join(outsideWorkspace, 'source.txt'), 'outside source\n', 'utf8')
const aliasErrorInfo = (error, link, target) => ({ code: error?.code ?? null, errno: error?.errno ?? null, syscall: error?.syscall ?? null, message: String(error?.message ?? error), platform: process.platform, linkType: aliasLinkType, link, target })
const unlinkOwnAlias = (path) => { try { const stat = lstatSync(path); if (stat.isSymbolicLink()) unlinkSync(path); else if (process.platform === 'win32') rmdirSync(path) } catch {} }
let aliasInsideCreated = false
let aliasOutsideCreated = false
let aliasInsideCreateError = null
try {
  try { symlinkSync(actualWorkspace, aliasInside, aliasLinkType); aliasInsideCreated = true } catch (error) { aliasInsideCreateError = error }
  if (!aliasInsideCreated) {
    const detail = aliasErrorInfo(aliasInsideCreateError, aliasInside, actualWorkspace)
    console.log('SKIP  ' + JSON.stringify({ scope: 'G3-K-alias-inside', reason: '平台能力探针失败，未进入factory断言', ...detail }))
    console.log('SKIP  ' + JSON.stringify({ scope: 'G3-K-alias-outside', reason: '平台能力探针失败，未进入真实边界断言', ...detail }))
    skip += 2
  } else {
    const sameAliasPath = (actual, expected) => actual !== null && (process.platform === 'win32' ? String(actual).toLowerCase() === String(expected).toLowerCase() : String(actual) === String(expected))
    let nativeInside = null
    let nativeInsideError = null
    try { nativeInside = typeof realpathSync.native === 'function' ? realpathSync.native(aliasInside) : null } catch (error) { nativeInsideError = error }
    const aliasCapability = nativeInside !== null && sameAliasPath(nativeInside, actualWorkspace)
    if (!aliasCapability) {
      const detail = nativeInsideError !== null ? aliasErrorInfo(nativeInsideError, aliasInside, actualWorkspace) : { code: nativeInside === null ? 'REALPATH_NATIVE_UNAVAILABLE' : 'REALPATH_TARGET_MISMATCH', errno: null, syscall: 'realpathSync.native', message: 'native realpath 未解析到actual workspace', platform: process.platform, linkType: aliasLinkType, link: aliasInside, target: actualWorkspace, observed: nativeInside }
      console.log('SKIP  ' + JSON.stringify({ scope: 'G3-K-alias-inside', reason: '别名创建后native realpath能力不足，未进入factory断言', ...detail }))
      console.log('SKIP  ' + JSON.stringify({ scope: 'G3-K-alias-outside', reason: '别名创建后native realpath能力不足，未进入真实边界断言', ...detail }))
      skip += 2
    } else {
      const aliasRecord = { path: 'source.txt', role: 'main', operation: '修改', points: [{ id: 'M1', location: 'L1-1', range: 'L1-1', anchor: 'shared source', action: '通过工作区内目录别名核实', acceptance: '目录别名内部源修改结构成立', expectations: ['真实路径仍在subject workspace/actual'] }] }
      const aliasPair = g3OperationPair(aliasRecord)
      const aliasAtomicBefore = opAtomic.length
      let aliasError = null
      try { await opDef.execute({ spec: aliasPair.spec, taskName: 'alias-inside' }, execFake(aliasInside)) } catch (caught) { aliasError = String(caught.message) }
      check('G3-K 工作区内目录别名真实修改通过', aliasError, null)
      check('G3-K 工作区内目录别名仅一次atomic', opAtomic.length, aliasAtomicBefore + 1)
      const aliasBatchRecord = (path, action) => ({ path, role: 'main', operation: '修改', points: [{ id: 'M1', location: 'L1-1', range: 'L1-1', anchor: 'shared source', action, acceptance: '两个声明的真实目标身份可核对', expectations: ['重复真实目标必须在提交前拒绝'] }] })
      const aliasExistingBatchRecords = [aliasBatchRecord('actual/source.txt', '核实已有目标真实身份'), aliasBatchRecord('alias-internal/source.txt', '核实已有别名真实身份')]
      const aliasNewBatchRecords = [aliasBatchRecord('actual/new.txt', '核实新建目标真实身份'), aliasBatchRecord('alias-internal/new.txt', '核实新建别名真实身份')].map((record) => ({ ...record, operation: '新建', points: [{ id: 'M1', location: '', anchor: '', action: '新建 ' + record.path, acceptance: '新建目标缺席且真实身份唯一', expectations: ['重复真实目标必须在提交前拒绝'] }] }))
      // spec 化：两个任务各一个文件记录，重复真实目标由源核实统一拒绝（不再手写两份正文）。
      const aliasBatchSpec = (records, label) => ({
        backupFolder: 'g3-alias-batch-bk-20261213233049',
        dispatchNote: label + '声明G1/G2两个任务与真实目标归属，工厂应先核实源并拒绝重复身份',
        reviewNote: '逐任务核对G1/G2同文件操作与真实目标拒绝结果，不以摘要替代工厂证据',
        tasks: records.map((record, index) => {
          const operation = g3SpecOperation(record.operation)
          return {
            title: 'G3真实合同任务',
            group: 'G' + (index + 1),
            expectations: ['真实目标归属与副作用可复核'],
            selfChecks: ['运行有限结构与落盘断言'],
            prohibitions: ['不得把任意占位正文当作合法成功输入'],
            formalAcceptance: index === 1 ? ['check-1', 'check-2'] : ['check-1'],
            files: [{ path: record.path, operation, ...(operation === 'modify' ? { encoding: 'utf-8' } : {}), points: record.points.map((point) => g3SpecPoint(record.path, operation, point)) }],
          }
        }),
        checks: [
          { id: 'check-1', title: '真实目标归属与副作用复核', reviewGroup: 'R1', evidenceMode: '执行取证', workdir: '.', checks: ['读取实际目标并核对重复归属在atomic前失败'], evidence: ['错误包含多个文件记录指向同一真实目标且目录/base/session id/atomic不变'] },
          { id: 'check-2', title: '第二任务独立目标复核', reviewGroup: 'R2', evidenceMode: '执行取证', workdir: '.', checks: ['核对第二任务路径与第一任务归属映射'], evidence: ['已有目标和缺席目标两组均在提交前拒绝且无副作用'] },
        ],
      })
      const aliasExistingBatchSpec = aliasBatchSpec(aliasExistingBatchRecords, '已有目标')
      const aliasExistingBatch = g3SpecRender(aliasExistingBatchSpec, subjectWorkspace)
      checkTrue('G3-K 已有目标目录别名碰撞纯合同合法', validateSavePlanContract(aliasExistingBatch.plan, aliasExistingBatch.checklist).ok === true)
      await assertG3SourceFailure('已有目标目录别名碰撞', { spec: aliasExistingBatchSpec }, '多个文件记录指向同一真实目标', subjectWorkspace)
      const aliasNewBatchSpec = aliasBatchSpec(aliasNewBatchRecords, '新建目标')
      const aliasNewBatch = g3SpecRender(aliasNewBatchSpec, subjectWorkspace)
      checkTrue('G3-K 新建目标目录别名碰撞纯合同合法', validateSavePlanContract(aliasNewBatch.plan, aliasNewBatch.checklist).ok === true)
      await assertG3SourceFailure('新建目标目录别名碰撞', { spec: aliasNewBatchSpec }, '多个文件记录指向同一真实目标', subjectWorkspace)
      try { symlinkSync(outsideWorkspace, aliasOutside, aliasLinkType); aliasOutsideCreated = true } catch (error) {
        const detail = aliasErrorInfo(error, aliasOutside, outsideWorkspace)
        console.error('G3-K-ERROR ' + JSON.stringify({ scope: 'G3-K-alias-outside-create', reason: '能力已探针通过但第二别名夹具创建失败', ...detail }))
        checkTrue('G3-K alias outside夹具创建成功', false)
      }
      if (aliasOutsideCreated) {
        let nativeOutside = null
        let nativeOutsideError = null
        try { nativeOutside = typeof realpathSync.native === 'function' ? realpathSync.native(aliasOutside) : null } catch (error) { nativeOutsideError = error }
        const outsideCapability = nativeOutside !== null && sameAliasPath(nativeOutside, outsideWorkspace)
        if (!outsideCapability) {
          const detail = nativeOutsideError !== null ? aliasErrorInfo(nativeOutsideError, aliasOutside, outsideWorkspace) : { code: nativeOutside === null ? 'REALPATH_NATIVE_UNAVAILABLE' : 'REALPATH_TARGET_MISMATCH', errno: null, syscall: 'realpathSync.native', message: 'native realpath 未解析到outside workspace', platform: process.platform, linkType: aliasLinkType, link: aliasOutside, target: outsideWorkspace, observed: nativeOutside }
          console.error('G3-K-ERROR ' + JSON.stringify({ scope: 'G3-K-alias-outside-probe', reason: '第二别名创建成功但native realpath探针失败', ...detail }))
          checkTrue('G3-K alias outside native realpath探针通过', false)
        } else {
          const outsideSourceRecord = { path: 'alias-outside/source.txt', role: 'main', operation: '修改', points: [{ id: 'M1', location: 'L1-1', range: 'L1-1', anchor: 'outside source', action: '验证已有源真实路径逃逸拒绝', acceptance: '真实路径逃逸被拒且无发布副作用', expectations: ['目标真实路径越出subject workspace'] }] }
          await assertG3SourceFailure('别名已有源真实路径逃逸', g3OperationPair(outsideSourceRecord), '[path-policy:REALPATH_ESCAPE]', subjectWorkspace)
          const outsideNewRecord = { path: 'alias-outside/new-file.txt', role: 'main', operation: '新建', points: [g3Point('M1', 'alias-outside/new-file.txt', '新建')] }
          await assertG3SourceFailure('别名新建父目录真实路径逃逸', g3OperationPair(outsideNewRecord), '[path-policy:REALPATH_ESCAPE]', subjectWorkspace)
        }
      }
    }
  }
} finally {
  if (aliasOutsideCreated) unlinkOwnAlias(aliasOutside)
  if (aliasInsideCreated) unlinkOwnAlias(aliasInside)
}


// 行漂移三类：保存核实旧范围后再实际插行/改名/删除，验收只看改后语义并记录新行号。
const g3LF = String.fromCharCode(10)
const g3CR = String.fromCharCode(13)
function g3LineOf(text, needle) {
  const normalized = text.split(g3CR + g3LF).join(g3LF).split(g3CR).join(g3LF)
  const index = normalized.split(g3LF).findIndex((line) => line.includes(needle))
  return index < 0 ? null : index + 1
}
function g3DriftAcceptance(label, text, needle, expectedLine) {
  const actualLine = g3LineOf(text, needle)
  const oldPresent = text.includes('oldSymbol')
  return label === '函数改名' ? actualLine === expectedLine && !oldPresent : label === '旧符号删除' ? actualLine === expectedLine && !oldPresent : actualLine === expectedLine
}
const driftCases = [
  { label: '前插行', path: 'fixtures/drift-insert.txt', initial: ['fixture fixtures/drift-insert.txt', 'old body', ''].join(g3LF), after: ['inserted prefix', 'fixture fixtures/drift-insert.txt', 'old body', ''].join(g3LF), needle: 'fixture fixtures/drift-insert.txt', expectedLine: 2, acceptance: '插入前缀后验收锚点位于第2行' },
  { label: '函数改名', path: 'fixtures/drift-rename.txt', initial: ['oldSymbol', ''].join(g3LF), after: ['newSymbol', ''].join(g3LF), needle: 'newSymbol', expectedLine: 1, acceptance: 'newSymbol 存在且 oldSymbol 不存在' },
  { label: '旧符号删除', path: 'fixtures/drift-delete.txt', initial: ['oldSymbol', 'keepSymbol', ''].join(g3LF), after: ['keepSymbol', ''].join(g3LF), needle: 'keepSymbol', expectedLine: 1, acceptance: 'oldSymbol 不存在且 keepSymbol 保留' },
]
for (const drift of driftCases) {
  writeFileSync(join(work, drift.path), drift.initial, 'utf8')
  const oldNeedle = drift.label === '函数改名' || drift.label === '旧符号删除' ? 'oldSymbol' : drift.needle
  const record = { path: drift.path, role: 'main', operation: '修改', points: [{ id: 'M1', location: 'L1-1', range: 'L1-1', anchor: oldNeedle, action: '按旧锚点保存后执行漂移场景', acceptance: drift.acceptance, expectations: ['改后结构行为成立'] }] }
  const pair = g3OperationPair(record)
  let saveError = null
  try { await opDef.execute({ spec: pair.spec, taskName: 'drift-' + drift.label }, execFake(work)) } catch (caught) { saveError = String(caught.message) }
  checkTrue('G3-J ' + drift.label + ' 保存时旧范围/锚点核实通过', saveError === null)
  writeFileSync(join(work, drift.path), drift.after, 'utf8')
  const afterText = readFileSync(join(work, drift.path), 'utf8')
  const actualLine = g3LineOf(afterText, drift.needle)
  check('G3-J ' + drift.label + ' 改后实际新行号', actualLine, drift.expectedLine)
  checkTrue('G3-J ' + drift.label + ' 改后独立结构/行为期望', g3DriftAcceptance(drift.label, afterText, drift.needle, drift.expectedLine))
  console.log('G3-J-PHYSICAL ' + JSON.stringify({ path: drift.path, actualLine }))
}
check('G3-J 前插行漏插反例被识别', g3DriftAcceptance('前插行', 'fixture fixtures/drift-insert.txt\nold body\n', 'fixture fixtures/drift-insert.txt', 2), false)
check('G3-J 函数改名旧符号残留反例被识别', g3DriftAcceptance('函数改名', 'newSymbol\noldSymbol\n', 'newSymbol', 1), false)
check('G3-J 旧符号删除漏删反例被识别', g3DriftAcceptance('旧符号删除', 'oldSymbol\nkeepSymbol\n', 'keepSymbol', 1), false)

const g3StubCalls = []
const g3StubFactory = createSaveToolFactories({
  savePlanDir: '.extra-plan',
  atomicCommit: (...args) => g3StubCalls.push(['atomic', args]),
  getPathContext: () => pathContextForDir(work),
})
const g3StubPlanDef = g3StubFactory.defineSavePlan()
for (let index = 0; index < g3FixtureCases.length; index += 1) {
  const [label, fixture] = g3FixtureCases[index]
  // 翻转 4：原断言「stub 执行被合同拒绝」→ 现在无例外地走合法路径；该用例的成功、双 paths 与 atomic 恰一次
  // 由本循环统一断言（stub execute未抛错 / 只调用一次atomic且双写两项 / 返回两个路径），不再单独占一条缺口断言。
  const before = g3StubCalls.length
  let result
  try {
    result = await g3StubPlanDef.execute({ spec: fixture.spec, taskName: 'g3-' + index }, execFake(work))
  } catch (error) {
    result = null
    checkTrue(label + ' stub execute合法正文未抛错：' + String(error.message), false)
  }
  const calls = g3StubCalls.slice(before)
  const atomic = calls.find((item) => item[0] === 'atomic')
  const entries = atomic !== undefined && Array.isArray(atomic[1][2]) ? atomic[1][2] : []
  check('G3-H ' + label + ' 只调用一次atomic且双写两项', calls.map((item) => item[0]), ['atomic'])
  checkBounded('G3-H ' + label + ' 两项正文逐字保持', entries.map((entry) => g3PromotedTextOf(entry.content)), [fixture.plan, fixture.checklist], textListBrief)
  check('G3-H ' + label + ' structured output仅paths', result === null ? [] : Object.keys(result), ['paths'])
  checkTrue('G3-H ' + label + ' 返回两个路径', result !== null && Array.isArray(result.paths) && result.paths.length === 2 && result.paths.every((path) => typeof path === 'string'))
}
const g3RenderFixture = g3FixtureCases.find((entry) => entry[0] === 'G3-E 双任务收尾全局组合')[1]
const g3RenderPlan = g3RenderFixture.plan.replace('- 派遣说明：本夹具声明实际任务、文件、依赖与执行组，完成后按原文冻结并验收', '- 派遣说明：本夹具声明实际任务、文件、依赖与执行组，完成后按原文冻结并验收 PLAN_FIELD_SENTINEL')
const g3RenderChecklist = g3RenderFixture.checklist.replace('- 验收说明：按任务和检查ID复核合同，漏项、矛盾与过期证据不得通过', '- 验收说明：按任务和检查ID复核合同，漏项、矛盾与过期证据不得通过 CHECKLIST_FIELD_SENTINEL')
const g3ContentBlocks = savePlanDef.output.render({ plan: g3RenderPlan, checklist: g3RenderChecklist }, { paths: ['方案-g3-render.md', '验收-g3-render.md'] })
const g3RenderText = Array.isArray(g3ContentBlocks) && g3ContentBlocks.length === 1 && g3ContentBlocks[0].type === 'text' ? g3ContentBlocks[0].text : ''
check('G3-H render返回精确双路径', g3RenderText, '方案-g3-render.md\n验收-g3-render.md')
checkTrue('G3-H render不回流正文sentinel/结构/摘要', !g3RenderText.includes('PLAN_FIELD_SENTINEL') && !g3RenderText.includes('CHECKLIST_FIELD_SENTINEL') && !g3RenderText.includes('派遣摘要（') && !g3RenderText.includes('[任务'))

const invalidStructurePlan = g3FixtureCases[0][1].plan + '\n- 期望：方案中不允许的错位字段\n【探查者已核实】证据：pe-test/g3-fixtures/missing-evidence-report.md'
const invalidResource = makeG3Fixture({ slug: 'invalid-resource', taskCount: 2, resourceConflict: true })
const closureFixture = makeG3Fixture({ slug: 'invalid-closure', closure: true })
const closureStart = closureFixture.checklist.indexOf('\n[收尾]')
const checkStart = closureFixture.checklist.indexOf('\n[检查1]', closureStart)
const invalidClosure = {
  plan: closureFixture.plan,
  checklist: closureStart >= 0 && checkStart > closureStart ? closureFixture.checklist.slice(0, closureStart) + closureFixture.checklist.slice(checkStart) : closureFixture.checklist,
}
const oversizedSummary = makeG3Fixture({ slug: 'invalid-summary', taskCount: 20, pad: '摘要上限复现文本'.repeat(120) })
// 早拒拆两条路径（新契约预期结果）：① 文本层=校验器仍吃文本（编辑后的草稿走同一条校验）；② spec 层=normalize/合同层拒绝。
const invalidTextCases = [
  ['G3-H 非法结构含证据标记', { plan: invalidStructurePlan, checklist: g3FixtureCases[0][1].checklist, needle: '字段出现在错误结构块', evidenceGuard: true }],
  ['G3-E 收尾双文档不一致', { plan: invalidClosure.plan, checklist: invalidClosure.checklist, needle: '收尾' }],
]
for (const [label, item] of invalidTextCases) {
  const outcome = validateSavePlanContract(item.plan, item.checklist)
  checkTrue(label + ' 在合同校验处拒绝（文本层路径，validator 原样吃文本）', outcome.ok === false && String(outcome.error).includes('文件级任务合同校验不通过') && String(outcome.error).includes(item.needle))
  if (item.evidenceGuard === true) checkTrue(label + ' 未先触发证据文件IO', !String(outcome.error).includes('证据文件不存在'))
}
const cloneG3Spec = (spec) => JSON.parse(JSON.stringify(spec))
const g3LegalBaseSpec = g3FixtureCases[0][1].spec
const invalidRefSpec = cloneG3Spec(g3LegalBaseSpec)
invalidRefSpec.tasks[0].formalAcceptance = ['check-1', 'check-9']
const invalidRefModel = normalizeG3Spec(invalidRefSpec)
checkTrue('G3-H 非法检查引用走 normalize 层拒绝（spec. 路径精确指向违规字段）', invalidRefModel.diagnostics.length === 1 && invalidRefModel.diagnostics[0].startsWith('spec.tasks[0].formalAcceptance[1]'))
function includesG3DraftHint(message, files) {
  return message.includes('可用 edit_plan_draft 修改草稿') && files.length === 2 && files.every((file) => file?.name.endsWith('.md_mid') && message.includes('.extra-plan/draft/' + file.name))
}
{
  // B4：对照规范诊断中的回显与真实字段，沿用普通 Node 夹具，不触碰真实宿主。
  let commits = 0
  const drafts = []
  const pathContext = pathContextForDir(work)
  const factory = createSaveToolFactories({
    savePlanDir: '.extra-plan',
    atomicCommit: () => { commits += 1 },
    atomicReplace: (_dir, files) => { drafts.push(files) },
    getPathContext: () => pathContext,
  })
  checkTrue('B4-9 探查公开描述使用四字段总量上限', factory.defineSaveProbe().description.includes('总量最多 ' + saveContractNamespace.PROBE_LIMITS.maxTotalChars + ' 字'))
  check('B4-10 只移除内部文本复核的导出', Object.keys(saveFactories), [
    'createSaveToolFactories', 'cwdOf', 'pathContextOf', 'preparePlanDocuments', 'specDiagnosticsMessage',
    'unexploredMarkerOf', 'verifyPlanSources', 'verifyProbeEvidenceRef',
  ])

  const marker = '【待确认：B4夹具】'
  const markedSpec = cloneG3Spec(g3LegalBaseSpec)
  markedSpec.dispatchNote = marker
  const rejected = preparePlanDocuments(normalizeG3Spec(markedSpec), { pathContext })
  check('B4-12 失败只返回 failures，真实标记原文与路径仍在',
    [Object.keys(rejected), rejected.failures.find(({ stage }) => stage === 'unexplored')?.markers],
    [['failures'], [{ marker, path: 'spec.dispatchNote' }]])
  const skipped = preparePlanDocuments(normalizeG3Spec(g3LegalBaseSpec), { pathContext, verifyText: false })
  check('B4-12 不复核文本时只返回空失败数组', skipped, { failures: [] })
  const rendered = preparePlanDocuments(normalizeG3Spec(g3LegalBaseSpec), { pathContext })
  checkBounded('B4-12 正常文本复核仍交付原正文与空失败数组', rendered, {
    planText: g3FixtureCases[0][1].plan, checklistText: g3FixtureCases[0][1].checklist, failures: [],
  }, renderedBrief)

  const rangePath = 'spec.tasks[0].files[0].points[0].range'
  const missing = 'b4-missing-range-proof-fixture.md'
  const evidenceRef = '【探查者已核实】证据来源：' + missing
  const savePlan = factory.defineSavePlan()
  for (const [label, range] of [['标记', marker], ['证据', evidenceRef]]) {
    const spec = cloneG3Spec(g3LineInvalidRangeSpec)
    spec.tasks[0].files[0].points[0].range = range
    const before = drafts.length
    let message = ''
    try { await savePlan.execute({ spec }, execFake(work)) } catch (error) { message = String(error.message) }
    const files = drafts[before] || []
    const base = files[0]?.name.slice('方案-'.length, -'.md_mid'.length)
    const pair = base && files.length === 2 ? saveContractNamespace.readSpecDraftPair(base, files[0].content, files[1].content) : null
    checkTrue('B4-13 ' + label + '原结构诊断保留，零正式提交且原 spec 成对封存',
      message.includes('spec 结构规范失败') && message.includes(rangePath + '：行号范围必须写成起止两端，如 L41-43 或 L41-41')
      && commits === 0 && drafts.length === before + 1 && includesG3DraftHint(message, files) && pair?.json === JSON.stringify(spec, null, 2))
    const lines = message.split('\n')
    if (label === '标记') {
      check('B4-13 标记仅命中真实 range 字段', lines.filter((line) => line.startsWith('- 命中标记')),
        ['- 命中标记「' + marker + '」：' + rangePath])
    } else {
      check('B4-13 只对真实 range 中缺失的证据报错一次', lines.filter((line) => line.includes('证据文件不存在：')),
        ['save_plan: 【探查者已核实】证据文件不存在：' + JSON.stringify(missing)])
    }
  }
}
const invalidEffects = { atomic: 0, replace: 0, files: [] }
const invalidFactory = createSaveToolFactories({
  savePlanDir: '.extra-plan',
  atomicCommit: () => { invalidEffects.atomic += 1 },
  atomicReplace: (_dir, files) => { invalidEffects.replace += 1; invalidEffects.files = files },
  getPathContext: () => pathContextForDir(work),
})
const invalidPlanDef = invalidFactory.defineSavePlan()
// layerText 区分失败层：跨执行组资源冲突已前移到 spec 层（spec.* 路径诊断），摘要超限仍走文本层合同。
async function rejectG3Contract(label, spec, needle, layerText = '文件级任务合同校验不通过') {
  const before = invalidEffects.replace
  let message = ''
  try {
    await invalidPlanDef.execute({ spec, taskName: 'g3-invalid' }, execFake(work))
  } catch (error) {
    message = String(error.message)
  }
  checkTrue(label + ' 合同失败留同对草稿，提示工具与两条实际路径', message.includes(needle) && message.includes(layerText) && invalidEffects.atomic === 0 && invalidEffects.replace === before + 1 && includesG3DraftHint(message, invalidEffects.files))
}
const g3DateBeforeInvalid = globalThis.Date
const g3FixedMillis = 1893456000123
class G3FixedDate extends g3DateBeforeInvalid {
  constructor(...args) { super(...(args.length === 0 ? [g3FixedMillis] : args)) }
}
let invalidBaseBefore
let invalidBaseAfter
try {
  globalThis.Date = G3FixedDate
  invalidBaseBefore = saveArtifactBase('g3-invalid-sequence', 'g3-session-123')
  await rejectG3Contract('G3-H 跨执行组资源冲突', invalidResource.spec, '独占资源', 'spec 结构规范失败')
  await rejectG3Contract('G3-F 摘要超过上限' + saveContractNamespace.SAVE_PLAN_LIMITS.maxSummaryChars + '字符', oversizedSummary.spec, '派遣摘要')
  invalidBaseAfter = saveArtifactBase('g3-invalid-sequence', 'g3-session-123')
} finally {
  globalThis.Date = g3DateBeforeInvalid
}
const g3InvalidBaseSequence = (value) => Number((String(value).match(/-(\d+)$/) || [])[1])
// 两种正文错误均可在原稿修复，各消耗一次 base、各写一对草稿。
checkTrue('G3-H 非法合同恢复Date、零正式提交、各写同对草稿且base逐例推进', globalThis.Date === g3DateBeforeInvalid && invalidEffects.atomic === 0 && invalidEffects.replace === 2 && g3InvalidBaseSequence(invalidBaseAfter) === g3InvalidBaseSequence(invalidBaseBefore) + 3)

// ── spec 保真草稿矩阵：有内容的错误按同一待修区合同保留；硬拒另行断言。 ──
const g3NormalizeFailEffects = { atomic: 0, replace: 0, files: [] }
const g3NormalizeFailFactory = createSaveToolFactories({
  savePlanDir: '.extra-plan',
  atomicCommit: () => { g3NormalizeFailEffects.atomic += 1 },
  atomicReplace: (_dir, files) => { g3NormalizeFailEffects.replace += 1; g3NormalizeFailEffects.files = files },
  getPathContext: () => pathContextForDir(work),
})
const g3NormalizeFailDef = g3NormalizeFailFactory.defineSavePlan()
const g3TwoTaskBaseSpec = g3FixtureCases[5][1].spec
const g3NormalizeFailCases = [
  ['任务超过上限', [g3FixtureSpec({ slug: 'draft-tasks-over', taskCount: saveContractNamespace.SAVE_PLAN_LIMITS.maxTasks + 1 }), 'spec.tasks']],
  ['检查 id 超过上限', (() => { const spec = cloneG3Spec(g3LegalBaseSpec); spec.checks[0].id = 'a'.repeat(saveContractNamespace.SAVE_PLAN_SPEC_LIMITS.maxCheckIdLen + 1); return [spec, 'spec.checks[0].id'] })()],
  ['检查 id 重复', (() => { const spec = cloneG3Spec(g3LegalBaseSpec); spec.checks.push(cloneG3Spec(g3LegalBaseSpec.checks[0])); return [spec, 'spec.checks[1].id'] })()],
  ['正式验收引用不存在', (() => { const spec = cloneG3Spec(g3LegalBaseSpec); spec.tasks[0].formalAcceptance = ['check-9']; return [spec, 'spec.tasks[0].formalAcceptance[0]'] })()],
  ['验收点 location 为空', (() => { const spec = cloneG3Spec(g3LegalBaseSpec); spec.tasks[0].files[0].points[0].acceptance.location = ''; return [spec, 'spec.tasks[0].files[0].points[0].acceptance.location'] })()],
  ['check 动作或证据为空', (() => { const spec = cloneG3Spec(g3LegalBaseSpec); spec.checks[0].checks = []; spec.checks[0].evidence = ['']; return [spec, 'spec.checks[0].checks'] })()],
  ['非法 operation', (() => { const spec = cloneG3Spec(g3LegalBaseSpec); spec.tasks[0].files[0].operation = 'rename'; return [spec, 'spec.tasks[0].files[0].operation'] })()],
  ['modify 缺 anchor', (() => { const spec = cloneG3Spec(g3LegalBaseSpec); delete spec.tasks[0].files[0].points[0].anchor; return [spec, 'spec.tasks[0].files[0].points[0].anchor'] })()],
  ['依赖成环', (() => { const spec = cloneG3Spec(g3TwoTaskBaseSpec); spec.tasks[0].dependsOn = [2]; spec.tasks[0].dependencyReason = '互为前置（成环用例）'; spec.tasks[1].dependsOn = [1]; spec.tasks[1].dependencyReason = '互为前置（成环用例）'; return [spec, 'spec.tasks[0].dependsOn'] })()],
  ['孤儿 check', (() => { const spec = cloneG3Spec(g3LegalBaseSpec); spec.checks.push({ id: 'check-orphan', title: '孤儿检查', reviewGroup: 'R2', evidenceMode: '只读复核', workdir: '.', checks: ['孤儿检查动作'], evidence: ['孤儿证据'] }); return [spec, 'spec.checks[1].id'] })()],
]
const g3NormalizeFailResults = []
try {
  globalThis.Date = G3FixedDate
  const failBaseBefore = saveArtifactBase('g3-normalize-fail', 'g3-session-123')
  const failReplaceBefore = g3NormalizeFailEffects.replace
  const failAtomicBefore = g3NormalizeFailEffects.atomic
  for (const [label, item] of g3NormalizeFailCases) {
    const spec = item[0]
    const expectedPath = item[1]
    let message = ''
    try { await g3NormalizeFailDef.execute({ spec, taskName: 'normalize-fail' }, execFake(work)) } catch (error) { message = String(error.message) }
    const [plan, checklist] = g3NormalizeFailEffects.files
    const base = plan?.name.slice('方案-'.length, -'.md_mid'.length)
    const pair = plan && checklist && saveContractNamespace.readSpecDraftPair(base, plan.content, checklist.content)
    g3NormalizeFailResults.push({ label, message, expectedPath, hint: includesG3DraftHint(message, [plan, checklist]), sameData: pair?.json && JSON.stringify(JSON.parse(pair.json)) === JSON.stringify(spec) })
  }
  const failBaseAfter = saveArtifactBase('g3-normalize-fail', 'g3-session-123')
  const g3FailSeq = (value) => Number((String(value).match(/-(\d+)$/) || [])[1])
  for (const item of g3NormalizeFailResults) {
    checkTrue('G3-I 待修区·' + item.label + '：报错含精确 spec. 路径且原键值完整', item.message.includes('spec 结构规范失败') && item.message.includes(item.expectedPath) && item.hint && item.sameData)
  }
  const draftsAfterMatrix = failReplaceBefore + g3NormalizeFailCases.length
  checkTrue('G3-I 结构错误各生成一对草稿、各用一次 base、零正式工件', g3NormalizeFailResults.length === g3NormalizeFailCases.length && g3NormalizeFailEffects.replace === draftsAfterMatrix && g3NormalizeFailEffects.atomic === failAtomicBefore && g3FailSeq(failBaseAfter) === g3FailSeq(failBaseBefore) + g3NormalizeFailCases.length + 1)
  const partsBefore = g3FailSeq(saveArtifactBase('g3-hard', 'g3-session-123'))
  const hardCases = [
    ['无输入', undefined, 'spec 参数', 'normal'], ['空对象', {}, '没有可保留的字段', 'normal'],
    ['任务名超过上限', g3LegalBaseSpec, 'taskName 超过 32 字', 'x'.repeat(33)],
  ]
  for (const [label, spec, needle, taskName] of hardCases) {
    let message = ''
    try { await g3NormalizeFailDef.execute({ spec, taskName }, execFake(work)) } catch (error) { message = String(error.message) }
    checkTrue('G3-I ' + label + ' 硬拒且不提示草稿', message.includes(needle) && !message.includes('草稿：') && !message.includes('可用 edit_plan_draft'))
  }
  checkTrue('G3-I 硬拒零草稿零正式工件零 base', g3NormalizeFailEffects.replace === draftsAfterMatrix && g3NormalizeFailEffects.atomic === failAtomicBefore && g3FailSeq(saveArtifactBase('g3-hard', 'g3-session-123')) === partsBefore + 1)
  const hugeRaw = { ...g3LegalBaseSpec, extra: 'x'.repeat(saveContractNamespace.SAVE_PLAN_LIMITS.maxSummaryChars + 1) }
  let hugeError = ''
  try { await g3NormalizeFailDef.execute({ spec: hugeRaw }, execFake(work)) } catch (error) { hugeError = String(error.message) }
  checkTrue('G3-I 不用 JSON 体积代替摘要，值超 24000 的待修稿照实保留', hugeError.includes('spec.extra') && hugeError.includes('草稿：') && g3NormalizeFailEffects.files[0].content.includes(hugeRaw.extra) && g3NormalizeFailEffects.replace === draftsAfterMatrix + 1)
  let noContextError = ''
  try { await g3NormalizeFailDef.execute({ spec: hugeRaw }, execFake('')) } catch (error) { noContextError = String(error.message) }
  checkTrue('G3-I 有可修内容但上下文无效，不返回假路径也不写入', noContextError.includes('spec.extra') && noContextError.includes('会话缺少工作区路径') && !noContextError.includes('草稿：') && g3NormalizeFailEffects.replace === draftsAfterMatrix + 1 && g3NormalizeFailEffects.atomic === failAtomicBefore)
} finally {
  globalThis.Date = g3DateBeforeInvalid
}

{
  const { SAVE_PLAN_LIMITS, SAVE_PLAN_SPEC_LIMITS, PROBE_LIMITS, formatSavePlanSummary } = saveContractNamespace
  const spec = g3FixtureSpec({ slug: 'hard-limit-exact', taskCount: SAVE_PLAN_LIMITS.maxTasks })
  const exactId = 'a'.repeat(SAVE_PLAN_SPEC_LIMITS.maxCheckIdLen)
  spec.checks[0].id = exactId
  for (const task of spec.tasks) task.formalAcceptance = task.formalAcceptance.map((id) => id === 'check-1' ? exactId : id)
  const summaryOf = (input) => {
    const text = g3SpecRender(input)
    return validateSavePlanContract(text.plan, text.checklist)
  }
  const base = summaryOf(spec)
  if (!base.ok) throw new Error('精确上限夹具构造失败：' + base.error)
  spec.tasks[0].title += 'x'.repeat(SAVE_PLAN_LIMITS.maxSummaryChars - formatSavePlanSummary(base.summary).length)
  const exact = summaryOf(spec)
  const taskName = 'x'.repeat(PROBE_LIMITS.maxTaskNameLen)
  const definition = g3NormalizeFailDef
  const before = { ...g3NormalizeFailEffects }
  const result = await definition.execute({ spec, taskName }, execFake(work))
  checkTrue('G3-I 恰好20任务、任务名32字、检查ID64字、摘要24000字符通过并双写', exact.ok && exact.summary.summaryCharCount === 24000 && exact.summary.taskCount === 20 && result.paths.length === 2 && g3NormalizeFailEffects.atomic === before.atomic + 1 && g3NormalizeFailEffects.replace === before.replace)
  spec.tasks[0].title += 'x'
  let error = ''
  try { await definition.execute({ spec, taskName }, execFake(work)) } catch (caught) { error = String(caught.message) }
  const over = summaryOf(spec)
  checkTrue('G3-I 摘要24001字符留正文草稿，提示工具及路径且零新增正式工件', over.limitExceeded === true && error.startsWith(over.error) && includesG3DraftHint(error, g3NormalizeFailEffects.files) && g3NormalizeFailEffects.atomic === before.atomic + 1 && g3NormalizeFailEffects.replace === before.replace + 1)
  spec.checks[0].id += 'a'
  checkTrue('G3-I 检查ID65字符仍在结构层拒绝', normalizeG3Spec(spec).diagnostics.some((text) => text.startsWith('spec.checks[0].id：') && text.includes('最长 64 字')))
}

const tmpRoot = g3TmpRoot
try {
  const work = join(tmpRoot, 'work')
  mkdirSync(work, { recursive: true })
  writeFileSync(join(work, 'a.txt'), 'hello', 'utf8')
  const fakeRole = Object.freeze({
    executor: { id: 'smoke-exec-1', preset: 'extra-plan-executor', mode: 'workspace-write', schemas: ['read', 'glob', 'grep', 'write', 'edit'] },
    planner: { id: 'smoke-planner-1', preset: 'extra-plan-planner', mode: 'read-only', schemas: ['read', 'glob', 'grep'] },
    prober: { id: 'smoke-prober-1', preset: 'extra-plan-prober', mode: 'read-only', schemas: ['read', 'glob', 'grep'] },
    reviewer: { id: 'smoke-reviewer-1', preset: 'extra-plan-reviewer', mode: 'workspace-write', schemas: ['read', 'glob', 'grep'] },
  })
  function runtimeBaseline(session, mode) {
    if (modeOf(session) === mode) return
    session.append('sandbox/mode', { mode, source: 'delegation' })
  }
  const execFake = (cwd, role = 'executor') => {
    const selected = fakeRole[role] === undefined ? fakeRole.executor : fakeRole[role]
    const registry = makeToolsRegistry(selected.schemas)
    const agent = {
      session: makeSession({ cwd, id: selected.id, origin: 'subagent', delegationDepth: 1, parentSession: 'main-1', agentPreset: selected.preset }, []),
      options: {},
      ctx: makeAgentContext(registry),
    }
    runtimeBaseline(agent.session, selected.mode)
    return { agent }
  }
  const contextProbeArgs = {
    taskName: 'context',
    fileMap: [{ path: join(work, 'a.txt'), relation: '相关文件' }],
    focusAreas: [{ path: join(work, 'a.txt'), note: '重点' }],
    exclusions: [{ note: '排除说明' }],
    background: [{ topic: '背景', detail: '细节' }],
  }
  const missingCwdExec = { agent: { session: { header: { id: 'missing-cwd' } } } }
  const invalidIdExec = { agent: { session: { header: { cwd: work, id: '---' } } } }
  let missingCwdMessage = ''
  let invalidIdMessage = ''
  try { await saveProbeDef.execute(contextProbeArgs, missingCwdExec) } catch (error) { missingCwdMessage = String(error.message) }
  try { await saveProbeDef.execute(contextProbeArgs, invalidIdExec) } catch (error) { invalidIdMessage = String(error.message) }
  checkTrue('T3 缺 cwd 在 validateProbe 后按原文案拒绝', missingCwdMessage === 'save_probe: 会话缺少工作区路径，无法落盘')
  checkTrue('T3 非法 session id 按原文案拒绝', invalidIdMessage === 'save_probe: 会话缺少有效标识，无法隔离落盘事务')
  const contextCalls = []
  const providerSnapshots = []
  const contextFactory = createSaveToolFactories({
    savePlanDir: '.extra-plan',
    atomicCommit: (...args) => contextCalls.push(['atomic', args]),
    getPathContext: () => { const snapshot = pathContextForDir(work); providerSnapshots.push(snapshot); return snapshot },
  })
  const contextOneTaskFixture = g3FixtureCases[0][1]
  const contextPlanResult = await contextFactory.defineSavePlan().execute({ spec: contextOneTaskFixture.spec, taskName: 'order' }, execFake(work))
  const contextProbeResult = await contextFactory.defineSaveProbe().execute({ ...contextProbeArgs, taskName: 'order-probe', fileMap: [{ path: 'a.txt', relation: '相关文件' }], focusAreas: [{ path: 'a.txt', note: '重点' }] }, execFake(work))
  const atomicCalls = contextCalls.filter((item) => item[0] === 'atomic')
  checkTrue('T3 两次保存只各自调用一次 atomicCommit，不扫描旧事务', contextCalls.map((item) => item[0]).join('|') === 'atomic|atomic')
  checkTrue('T3 save_plan 提交双文件且返回 paths，save_probe 提交单文件且返回 path', atomicCalls.length === 2 && atomicCalls[0][1][2].length === 2 && atomicCalls[1][1][2].length === 1 && Array.isArray(contextPlanResult.paths) && typeof contextProbeResult.path === 'string')
  checkTrue('T3 每个调用各取一次上下文，探查提交复用首次对象', providerSnapshots.length === 2 && atomicCalls[0][1][4].pathContext === providerSnapshots[0] && atomicCalls[1][1][4].pathContext === providerSnapshots[1])
  let fallbackProviderCalls = 0
  const fallbackCommits = []
  const fallbackProbe = createSaveToolFactories({ savePlanDir: '.extra-plan', atomicCommit: (...args) => fallbackCommits.push(args), getPathContext: () => { fallbackProviderCalls += 1; return null } }).defineSaveProbe()
  await fallbackProbe.execute({ ...contextProbeArgs, fileMap: [{ path: 'a.txt', relation: '回落对照' }] }, execFake(work))
  checkTrue('T3 provider空值时仍正常回落且只取一次', fallbackProviderCalls === 1 && fallbackCommits.length === 1 && fallbackCommits[0][2].length === 1)
  checkBounded('T3 合法单任务正文逐字交给atomicCommit', atomicCalls[0][1][2].map((entry) => g3PromotedTextOf(entry.content)), [contextOneTaskFixture.plan, contextOneTaskFixture.checklist], textListBrief)
  check('T3 save_plan structured output仅paths', Object.keys(contextPlanResult), ['paths'])
  const probeRenderArgs = {
    taskName: 'smoke',
    fileMap: [{ path: 'a.txt', relation: '相关文件' }],
    focusAreas: [{ path: 'a.txt', note: '重点' }],
    exclusions: [{ note: '排除说明' }],
    background: [{ topic: '背景', detail: '细节' }],
  }
  const probeResult = await saveProbeDef.execute(probeRenderArgs, execFake(work, 'prober'))
  checkTrue('S16 save_probe 返回 {path}', probeResult !== null && typeof probeResult === 'object' && typeof probeResult.path === 'string')
  const probeFile = probeResult.path
  checkTrue('S17 线索文件位于 .extra-plan 且命名含 sessionTag/毫秒/pid/序号', typeof probeFile === 'string' && probeFile.includes(join(work, '.extra-plan')) && /线索-smoke-[A-Za-z0-9]+-\d{17}-\d+-\d+\.md$/.test(probeFile))
  checkTrue('S18 线索文件存在且与 renderProbeMarkdown 渲染期望逐字全等', existsSync(probeFile) && readFileSync(probeFile, 'utf8') === renderProbeMarkdown(probeRenderArgs))
  {
    const { default: nativeFs } = await import('node:fs')
    const { syncBuiltinESMExports } = await import('node:module')
    const inputFile = join(work, 'absolute-open-check.txt')
    writeFileSync(inputFile, '', 'utf8')
    const realPath = realpathSync(inputFile)
    const { openSync, closeSync, readSync } = nativeFs
    const absoluteArgs = (path) => ({ ...probeRenderArgs, taskName: 'abs-read', fileMap: [{ path, relation: '读取核实' }], focusAreas: [] })
    let committed = 0
    const absoluteProbe = createSaveToolFactories({
      savePlanDir: '.extra-plan', atomicCommit: () => { committed += 1 }, getPathContext: () => pathContextForDir(work),
    }).defineSaveProbe()
    const runWithOpen = (deny) => {
      let opened = 0
      let closed = 0
      let reads = 0
      let fd
      try {
        nativeFs.openSync = (path, ...args) => {
          if (path !== realPath) return openSync(path, ...args)
          opened += 1
          if (deny) throw Object.assign(new Error('模拟普通文件无法读取'), { code: 'EACCES' })
          fd = openSync(path, ...args)
          return fd
        }
        nativeFs.closeSync = (value) => { if (value === fd) closed += 1; return closeSync(value) }
        nativeFs.readSync = (value, ...args) => { if (value === fd) reads += 1; return readSync(value, ...args) }
        syncBuiltinESMExports()
        const result = absoluteProbe.execute(absoluteArgs(inputFile), execFake(work, 'prober'))
        return { result, opened, closed, reads }
      } finally {
        Object.assign(nativeFs, { openSync, closeSync, readSync })
        syncBuiltinESMExports()
      }
    }
    const accepted = runWithOpen(false)
    const success = await accepted.result
    checkTrue('S18a 绝对文件实际打开且关闭，不读取正文，报告归工作区', accepted.opened === 1 && accepted.closed === 1 && accepted.reads === 0 && committed === 1 && dirname(success.path) === join(work, '.extra-plan'))
    const denied = runWithOpen(true)
    let deniedMessage = ''
    try { await denied.result } catch (error) { deniedMessage = error.message }
    checkTrue('S18b 元数据可见但实际打开被拒时不写报告', existsSync(inputFile) && denied.opened === 1 && denied.closed === 0 && denied.reads === 0 && deniedMessage.includes('TARGET_UNREADABLE') && committed === 1)
    checkTrue('S18c 缺失路径及目录保持各自错误', validateProbe(absoluteArgs(join(work, 'missing-absolute.txt')), work)?.includes('不存在') && validateProbe(absoluteArgs(work), work)?.includes('TARGET_TYPE'))
  }
  checkTrue('S19 落盘后无残留 .tmp/.journal', readdirSync(join(work, '.extra-plan')).every((n) => !n.includes('.tmp-') && !n.startsWith('.journal-')))
  const rejectResult = await (async () => {
    try {
      await saveProbeDef.execute({ taskName: 'bad', fileMap: [{ path: '不存在.md', relation: 'r' }], focusAreas: [], exclusions: [], background: [] }, execFake(work, 'prober'))
      return false
    } catch (error) {
      return String(error.message).includes('不存在')
    }
  })()
  checkTrue('S20 校验拒绝面：不存在路径 → execute 抛错并指明', rejectResult)

  const invalidEffects = { atomic: 0 }
  const invalidProbe = createSaveToolFactories({
    savePlanDir: '.extra-plan',
    atomicCommit: () => { invalidEffects.atomic += 1 },
    getPathContext: () => pathContextForDir(work),
  }).defineSaveProbe()
  const invalidWork = join(tmpRoot, 'invalid-probe-work')
  mkdirSync(invalidWork)
  for (const [name, badArgs, expected] of [['null', null, '参数必须是对象'], ['undefined', undefined, '参数必须是对象'], ['空对象', {}, 'fileMap 必须是数组']]) {
    let errorMessage = ''
    try { await invalidProbe.execute(badArgs, execFake(invalidWork, 'prober')) } catch (error) { errorMessage = error instanceof Error ? error.message : '' }
    checkTrue('S20a 非法 ' + name + ' 按预期拒绝', errorMessage.startsWith('save_probe:') && errorMessage.includes(expected))
    check('S20a 非法 ' + name + ' 无提交及落盘', [invalidEffects.atomic, readdirSync(invalidWork)], [0, []])
  }
  const b2TaskNameLimitBefore = invalidEffects.atomic
  let b2TaskNameError
  try {
    await invalidProbe.execute({ ...contextProbeArgs, taskName: 'x'.repeat(saveContractNamespace.PROBE_LIMITS.maxTaskNameLen + 1) }, execFake(invalidWork, 'prober'))
  } catch (error) {
    b2TaskNameError = error
  }
  const b2TaskNameMessage = b2TaskNameError instanceof Error ? b2TaskNameError.message : ''
  checkTrue('B2 S20a 33 字 taskName 在 execute 校验阶段拒绝并报实际长度与上限', b2TaskNameError instanceof Error && b2TaskNameMessage.startsWith('save_probe:') && b2TaskNameMessage.includes('taskName') && b2TaskNameMessage.includes('长度 33') && b2TaskNameMessage.includes('上限 32'))
  check('B2 S20a 超长 taskName 拒绝无 atomicCommit 且 invalidWork 无残留', [invalidEffects.atomic, readdirSync(invalidWork)], [b2TaskNameLimitBefore, []])
  const RealDate = globalThis.Date
  const fixedMillis = 1893456000123
  class FixedDate extends RealDate {
    constructor(...args) {
      super(...(args.length === 0 ? [fixedMillis] : args))
    }
  }
  let baseBefore
  let baseAfter
  let invalidProbeError
  let invertedProbeError
  try {
    globalThis.Date = FixedDate
    baseBefore = saveArtifactBase('sequence', 'session-123456')
    try {
      await invalidProbe.execute(null, execFake(work, 'prober'))
    } catch (error) {
      invalidProbeError = error
    }
    try {
      await invalidProbe.execute({ fileMap: [], focusAreas: [{ path: 'a.txt', range: 'L34-12', note: '重点' }], exclusions: [], background: [] }, execFake(invalidWork))
    } catch (error) {
      invertedProbeError = error
    }
    baseAfter = saveArtifactBase('sequence', 'session-123456')
  } finally {
    globalThis.Date = RealDate
  }
  const artifactTail = /-(\d{17})-(\d+)-(\d+)$/
  const beforeMatch = baseBefore.match(artifactTail)
  const afterMatch = baseAfter.match(artifactTail)
  const beforeSeq = beforeMatch === null ? NaN : Number(beforeMatch[3])
  const afterSeq = afterMatch === null ? NaN : Number(afterMatch[3])
  checkTrue('S20c 非法 save_probe 抛出且消息带工具名前缀', invalidProbeError instanceof Error && String(invalidProbeError.message).startsWith('save_probe:'))
  checkTrue('S20c 倒序范围先拒绝且无文件提交', invertedProbeError instanceof Error && invertedProbeError.message.includes('结束行不得早于起始行') && readdirSync(invalidWork).length === 0)
  checkTrue('S20c 非法 save_probe 不消耗同毫秒序号且固定 Date 已恢复', globalThis.Date === RealDate && beforeMatch !== null && afterMatch !== null && beforeMatch[1] === afterMatch[1] && beforeMatch[2] === String(process.pid) && afterMatch[2] === String(process.pid) && Number.isInteger(beforeSeq) && Number.isInteger(afterSeq) && afterSeq === beforeSeq + 1 && invalidEffects.atomic === 0)
  const baseA = saveArtifactBase('collision', 'session-123456')
  const baseB = saveArtifactBase('collision', 'session-123456')
  checkTrue('S20b 同 task/session 同毫秒连续 base 不碰撞且含毫秒/pid/序号', baseA !== baseB && /collision-session1-\d{17}-\d+-\d+/.test(baseA) && /collision-session1-\d{17}-\d+-\d+/.test(baseB))

  // 旧 journal 仅作为历史哨兵：本轮保存不读取、不重放、不删除。
  const ep = join(work, '.extra-plan')
  const stalePlan = join(ep, '方案-stale.md')
  const staleCheck = join(ep, '验收-stale.md')
  const staleJournal = join(ep, '.journal-stale.json')
  const stalePlanTmp = join(ep, '方案-stale.md.tmp-x')
  const staleCheckTmp = join(ep, '验收-stale.md.tmp-x')
  const staleRecord = JSON.stringify({ planTmp: stalePlanTmp, checkTmp: staleCheckTmp, planFile: stalePlan, checkFile: staleCheck })
  writeFileSync(staleJournal, staleRecord)
  writeFileSync(stalePlanTmp, '旧残留-方案')
  writeFileSync(staleCheckTmp, '旧残留-验收')
  const stalePaths = [staleJournal, stalePlanTmp, staleCheckTmp]
  const staleBefore = stalePaths.map((path) => readFileSync(path))
  const productionFixture = g3FixtureCases.find((entry) => entry[0] === 'G3-E 双任务收尾全局组合')[1]
  const planResult = await savePlanDef.execute({ spec: productionFixture.spec, taskName: 'smoke2' }, execFake(work, 'planner'))
  const tsMatch = (p) => (String(p).match(/-[A-Za-z0-9]+-(\d{17})-\d+-\d+\.md$/) || [])[1]
  checkTrue('S21 save_plan 双文件落盘成功（同毫秒 artifact base）', Array.isArray(planResult.paths) && planResult.paths.length === 2 && existsSync(planResult.paths[0]) && existsSync(planResult.paths[1]) && tsMatch(planResult.paths[0]) === tsMatch(planResult.paths[1]))
  checkBounded('S21a 合法双任务正文逐字双写', planResult.paths.map((path) => g3PromotedTextOf(readFileSync(path, 'utf8'))), [productionFixture.plan, productionFixture.checklist], textListBrief)
  check('S21b save_plan structured output仅paths', Object.keys(planResult), ['paths'])
  checkTrue('S22 旧 journal/tmp 哨兵在 save_plan 后字节不变且不生成目标', !existsSync(stalePlan) && !existsSync(staleCheck) && stalePaths.every((path, index) => existsSync(path) && readFileSync(path).equals(staleBefore[index])))

  // 新 journal 哨兵同样不被下一次 save_probe 扫描或清理；本次只发布新参数对应文件。
  const staleTmp = join(ep, '线索-stale.md.tmp-y')
  const staleFile = join(ep, '线索-stale.md')
  const staleJournal2 = join(ep, '.journal-stale2.json')
  writeFileSync(staleTmp, 'stale')
  writeFileSync(staleJournal2, JSON.stringify({ session: 'smokeexe', entries: [{ tmp: staleTmp, file: staleFile }] }))
  const staleProbeJournalBefore = readFileSync(staleJournal2)
  const staleProbeTmpBefore = readFileSync(staleTmp)
  const freshProbe = await saveProbeDef.execute({ taskName: 'stale-new-call', fileMap: [{ path: 'a.txt', relation: 'r' }], focusAreas: [], exclusions: [], background: [] }, execFake(work))
  checkTrue('S23 save_probe 只处理新参数：旧 journal/tmp/目标字节均不变', typeof freshProbe?.path === 'string' && existsSync(freshProbe.path) && !existsSync(staleFile) && existsSync(staleJournal2) && existsSync(staleTmp) && readFileSync(staleJournal2).equals(staleProbeJournalBefore) && readFileSync(staleTmp).equals(staleProbeTmpBefore))
  check('S24 正常 save_probe 不产生新 journal（仅保留两个历史哨兵）', readdirSync(ep).filter((name) => name.startsWith('.journal-')).sort(), ['.journal-stale.json', '.journal-stale2.json'])
  const emptyArgsReject = await (async () => {
    try {
      await savePlanDef.execute({}, execFake(work))
      return false
    } catch (error) {
      return String(error.message).includes('save_plan')
    }
  })()
  checkTrue('S26 空参数防护：execute({}) 抛错且文案含 save_plan', emptyArgsReject)
  const specShapeRejects = await (async () => {
    const results = []
    for (const badSpec of [null, 'x', []]) {
      try {
        await savePlanDef.execute({ spec: badSpec }, execFake(work))
        results.push(false)
      } catch (error) {
        results.push(String(error.message).includes('spec 参数缺失或非对象'))
      }
    }
    return results
  })()
  checkTrue('S27 save_plan spec 形状防护：null/字符串/数组均按非对象拒绝', specShapeRejects.length === 3 && specShapeRejects.every((item) => item === true))
  const undeclaredSpec = cloneG3Spec(g3FixtureCases[0][1].spec)
  undeclaredSpec.plan = 'x'
  const undeclaredModel = normalizeG3Spec(undeclaredSpec)
  checkTrue('S27 spec 未声明字段由 normalize 层拒绝', undeclaredModel.diagnostics.some((item) => item.includes('未声明字段，删除或改名后重提')))
} finally {
  rmSync(tmpRoot, { recursive: true, force: true })
}

// ── ⑤ 单次持久化逐阶段故障注入（无跨调用恢复） ─────────────────────────
// 桩只交给对应的一次调用（局部依赖对象），未提供的操作项回退默认 node:fs 实现；不使用全局 monkeypatch。
// 每个场景使用独立临时目录，finally 清理；失败断言保留首错、阶段和本次清理结果。
const isTmpName = (name) => name.indexOf('.tmp-') >= 0
const leftovers = (dir) => readdirSync(dir).filter(isTmpName).sort()
const contentsOf = (dir, names) => names.map((name) => readFileSync(join(dir, name), 'utf8'))
const pairOf = (base) => [{ name: '方案-' + base + '.md', content: 'PLAN-' + base }, { name: '验收-' + base + '.md', content: 'CHECK-' + base }]
const crossedAt = (dir, base) => [existsSync(join(dir, '方案-' + base + '.md')), existsSync(join(dir, '验收-' + base + '.md'))]
function thrownBy(fn) {
  try { fn(); return null } catch (error) { return error }
}
function inScenario(label, body) {
  const dir = makeWTemp('extra-plan-fault-' + label)
  try {
    body(dir)
  } catch (error) {
    fail += 1
    output.error('FAIL  F-' + label + ' 场景自身异常  (' + (error instanceof Error ? error.message : String(error)) + ')')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// F1 正常保存：两文件按序发布，成功不产生 journal/tmp。
inScenario('f1-ok', (dir) => {
  atomicCommit(dir, 'f1', pairOf('f1'))
  check('F1 正常双写：两目标内容与输入一致', contentsOf(dir, ['方案-f1.md', '验收-f1.md']), ['PLAN-f1', 'CHECK-f1'])
  check('F1 正常双写：tmp/journal 无残留', [leftovers(dir), readdirSync(dir).filter((name) => name.startsWith('.journal-'))], [[], []])
})

// F2 首次临时写失败：部分文件也只清理本次尝试的临时文件。
inScenario('f2-first-write', (dir) => {
  const injected = new Error('inject: first write failed')
  let writes = 0
  const error = thrownBy(() => atomicCommit(dir, 'f2', pairOf('f2'), {
    writeFileSync: (path, content, encoding) => {
      writes += 1
      writeFileSync(path, 'PARTIAL-f2', encoding)
      throw injected
    },
  }))
  checkTrue('F2 首写失败：保留首错与临时写入1阶段', error !== null && error.cause === injected && error.message.includes('阶段=临时写入1') && error.message.includes('inject: first write failed'))
  check('F2 首写失败：只清理本次临时文件且目标未发布', [writes, leftovers(dir), crossedAt(dir, 'f2')], [1, [], [false, false]])
})

// F3 后续临时写失败：首个临时文件和失败中的第二个临时文件均清理。
inScenario('f3-second-write', (dir) => {
  const injected = new Error('inject: second write failed')
  let writes = 0
  const error = thrownBy(() => atomicCommit(dir, 'f3', pairOf('f3'), {
    writeFileSync: (path, content, encoding) => {
      writes += 1
      writeFileSync(path, content, encoding)
      if (writes === 2) throw injected
    },
  }))
  checkTrue('F3 后续写失败：保留首错与临时写入2阶段', error !== null && error.cause === injected && error.message.includes('阶段=临时写入2') && error.message.includes('inject: second write failed'))
  check('F3 后续写失败：两笔临时文件清理且目标未发布', [writes, leftovers(dir), crossedAt(dir, 'f3')], [2, [], [false, false]])
})

// F4 首次发布失败：未发布目标不产生半套新工件。
inScenario('f4-first-publish', (dir) => {
  const injected = new Error('inject: first publish failed')
  let renames = 0
  const error = thrownBy(() => atomicCommit(dir, 'f4', pairOf('f4'), {
    renameSync: (from, to) => {
      renames += 1
      if (renames === 1) throw injected
      renameSync(from, to)
    },
  }))
  checkTrue('F4 首次发布失败：保留首错与发布1阶段', error !== null && error.cause === injected && error.message.includes('阶段=发布1') && error.message.includes('inject: first publish failed'))
  check('F4 首次发布失败：临时文件清理且目标未发布', [renames, leftovers(dir), crossedAt(dir, 'f4')], [1, [], [false, false]])
})

// F5 后续发布失败：已发布的首个新目标也属于本次半套工件并清理。
inScenario('f5-second-publish', (dir) => {
  const injected = new Error('inject: second publish failed')
  let renames = 0
  const error = thrownBy(() => atomicCommit(dir, 'f5', pairOf('f5'), {
    renameSync: (from, to) => {
      renames += 1
      if (renames === 2) throw injected
      renameSync(from, to)
    },
  }))
  checkTrue('F5 后续发布失败：保留首错与发布2阶段', error !== null && error.cause === injected && error.message.includes('阶段=发布2') && error.message.includes('inject: second publish failed'))
  check('F5 后续发布失败：已发布目标与余下临时文件均清理', [renames, leftovers(dir), crossedAt(dir, 'f5')], [2, [], [false, false]])
})

// F6 清理失败：首错/阶段不被覆盖，并报告残留路径与清理原因；其它本次文件继续清理。
inScenario('f6-cleanup-fail', (dir) => {
  const injected = new Error('inject: publish failed before cleanup')
  const cleanupError = new Error('inject: cleanup failed')
  let cleanupAttempts = 0
  const error = thrownBy(() => atomicCommit(dir, 'f6', pairOf('f6'), {
    renameSync: () => { throw injected },
    unlinkSync: (path) => {
      cleanupAttempts += 1
      if (cleanupAttempts === 1) throw cleanupError
      unlinkSync(path)
    },
  }))
  checkTrue('F6 清理失败：保留发布首错/阶段并附清理原因', error !== null && error.cause === injected && error.message.includes('阶段=发布1') && error.message.includes('inject: publish failed before cleanup') && error.message.includes('清理失败') && error.message.includes('inject: cleanup failed'))
  checkTrue('F6 清理失败：残留仅为本次首个临时文件且记录清理尝试', leftovers(dir).length === 1 && cleanupAttempts === 2)
})

// F7 预存文件保护：不覆盖预存目标，也不因失败清理它。
inScenario('f7-preexisting', (dir) => {
  const existing = join(dir, '方案-f7.md')
  writeFileSync(existing, 'PREEXISTING-f7')
  let writes = 0
  const error = thrownBy(() => atomicCommit(dir, 'f7', pairOf('f7'), {
    writeFileSync: (...args) => { writes += 1; writeFileSync(...args) },
  }))
  checkTrue('F7 预存目标立即拒绝且阶段/原因明确', error !== null && error.message.includes('阶段=准备目标') && error.message.includes('预存目标已存在'))
  check('F7 预存目标字节不变且未进入写入/清理', [writes, readFileSync(existing, 'utf8'), leftovers(dir), crossedAt(dir, 'f7')], [0, 'PREEXISTING-f7', [], [true, false]])
})

// F8 旧 journal 哨兵与预存文件不参与后续调用；第二次调用只发布自己的新参数。
inScenario('f8-retry-new-args', (dir) => {
  const oldJournal = join(dir, '.journal-old-sentinel.json')
  const oldTarget = join(dir, '方案-old-sentinel.md')
  writeFileSync(oldJournal, 'OLD-JOURNAL-BYTES')
  writeFileSync(oldTarget, 'OLD-TARGET-BYTES')
  atomicCommit(dir, 'f8', pairOf('f8'))
  atomicCommit(dir, 'f9', pairOf('f9'))
  check('F8/F9 第二次调用只处理新参数且旧现场字节不变', [contentsOf(dir, ['方案-f8.md', '验收-f8.md', '方案-f9.md', '验收-f9.md']), readFileSync(oldJournal, 'utf8'), readFileSync(oldTarget, 'utf8')], [['PLAN-f8', 'CHECK-f8', 'PLAN-f9', 'CHECK-f9'], 'OLD-JOURNAL-BYTES', 'OLD-TARGET-BYTES'])
  check('F8/F9 正常调用无新 journal/tmp', [leftovers(dir), readdirSync(dir).filter((name) => name.startsWith('.journal-'))], [[], ['.journal-old-sentinel.json']])
})

// 成对草稿：走真实工具 execute；计数只包真实持久化，不用替身代替落盘。
{
  const dir = makeWTemp('pair-edit')
  try {
    const draft = join(dir, '.extra-plan', 'draft')
    mkdirSync(draft, { recursive: true })
    const plan = join(draft, '方案-paired.md_mid')
    const paired = join(draft, '验收-paired.md_mid')
    // 待修区已是 spec-draft 封装：夹具用真实编码器生成合法成对草稿的一卷（方案卷），编辑改用 jsonPath。
    const pairDraftSpec = {
      dispatchNote: '成对草稿夹具：只写方案卷',
      reviewNote: '成对草稿夹具：逐项复核',
      tasks: [{
        title: '成对草稿任务',
        group: 'G1',
        expectations: ['成对草稿任务的交付结果可复核'],
        selfChecks: ['核对成对草稿'],
        prohibitions: ['不得只写单卷草稿'],
        formalAcceptance: ['check-1'],
        files: [{ path: 'fixtures/pair-edit.txt', operation: 'create', points: [{ action: '新建成对草稿目标', acceptance: { location: 'fixtures/pair-edit.txt 存在', expectations: ['目标文件存在'] } }] }],
      }],
      checks: [{ id: 'check-1', title: '成对草稿检查', reviewGroup: 'R1', evidenceMode: '只读复核', workdir: '.', checks: ['读取成对草稿目标并核对'], evidence: ['读取结果与期望一致'] }],
    }
    const pairDraftTexts = saveContractNamespace.encodeSpecDraft('paired', pairDraftSpec)
    const initial = Buffer.from(pairDraftTexts.planText, 'utf8')
    writeFileSync(plan, initial)
    let writes = 0
    let promotes = 0
    const def = createPlanDraftToolFactories({
      savePlanDir: '.extra-plan',
      atomicReplace: (...args) => { writes += 1; return atomicReplaceRaw(...args) },
      atomicCommit: (...args) => { promotes += 1; return atomicCommitRaw(...args) },
    }).defineEditPlanDraft()
    const edit = { path: '.extra-plan/draft/方案-paired.md_mid', edits: [{ jsonPath: 'tasks[0].title', value: '成对草稿任务（已改）' }] }
    const missing = await def.execute(edit, execFake(dir))
    // 缺卷在识别待修区（封装必须两卷）时即被拒，早于任何写回：配对确实缺失 → not-saved、零写回、零转正。
    checkTrue('PAIR-E1 配对确实缺失：零写回、零转正、仅留方案卷', missing.status === 'not-saved'
      && missing.error.includes('待修区封装损坏、缺卷或两卷不匹配') && writes === 0 && promotes === 0
      && readFileSync(plan, 'utf8') === pairDraftTexts.planText && !existsSync(paired)
      && readdirSync(draft).join() === '方案-paired.md_mid')
    writeFileSync(plan, initial)
    mkdirSync(paired)
    const sentinel = join(paired, 'sentinel.txt')
    writeFileSync(sentinel, 'untouched')
    const beforeEntries = readdirSync(draft).sort()
    let denied = null
    try { await def.execute(edit, execFake(dir)) } catch (error) { denied = error }
    checkTrue('PAIR-E2 配对为目录：原始错误链、零写回、零转正', denied?.message.includes('配对草稿无法读取')
      && denied.cause?.code === 'TARGET_TYPE' && writes === 0 && promotes === 0
      && readFileSync(plan).equals(initial) && readFileSync(sentinel, 'utf8') === 'untouched'
      && readdirSync(draft).sort().join() === beforeEntries.join())
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

for (const scenario of ['success', 'second-rename', 'first-missing', 'postcheck', 'restore-fails', 'identity-changed', 'snapshot-eacces']) {
  inScenario('pair-' + scenario, (dir) => {
    const files = [{ name: '方案-paired.md_mid', content: 'new plan' }, { name: '验收-paired.md_mid', content: 'new checklist' }]
    const [first, second] = files.map(({ name }) => join(dir, name))
    const oldPlan = Buffer.from([0xef, 0xbb, 0xbf, 0x41, 0x0d, 0x0a, 0xff])
    const oldCheck = Buffer.from([0x42, 0x0d, 0x0a, 0x00, 0xfe])
    const sentinel = join(dir, 'sentinel.txt')
    writeFileSync(sentinel, 'untouched')
    if (scenario !== 'first-missing') writeFileSync(first, oldPlan)
    writeFileSync(second, oldCheck)
    const renameFailure = new Error('inject: second rename failed')
    const restoreFailure = new Error('inject: restoring first failed')
    const eacces = Object.assign(new Error('inject: snapshot unreadable'), { code: 'EACCES' })
    const calls = []
    const error = thrownBy(() => atomicReplaceRaw(dir, files, {
      readFileSync: (path, ...args) => {
        if (scenario === 'snapshot-eacces' && path === second) throw eacces
        return readFileSync(path, ...args)
      },
      existsSync: (path) => scenario === 'postcheck' && path === second ? false : existsSync(path),
      renameSync: (from, to) => {
        const restore = from.endsWith('-restore')
        calls.push([to, restore])
        if (scenario === 'restore-fails' && restore && to === first) throw restoreFailure
        if (!restore && to === second && ['second-rename', 'first-missing', 'restore-fails', 'identity-changed'].includes(scenario)) {
          if (scenario === 'identity-changed') {
            const unrelated = join(dir, 'external-object')
            writeFileSync(unrelated, 'external version', { flag: 'wx' })
            renameSync(unrelated, first)
          }
          throw renameFailure
        }
        renameSync(from, to)
      },
    }, { pathContext: pathContextForDir(dir) }))
    const exactEntries = ['sentinel.txt', ...files.filter((_, i) => i !== 0 || scenario !== 'first-missing').map(x => x.name)].sort()
    check('PAIR-R ' + scenario + ' 目录项/无关哨兵保持', [readdirSync(dir).sort(), readFileSync(sentinel, 'utf8')], [exactEntries, 'untouched'])
    if (scenario === 'success') {
      check('PAIR-R success 双草稿均就位', [error, ...contentsOf(dir, files.map(x => x.name)), calls], [null, 'new plan', 'new checklist', [[first, false], [second, false]]])
      return
    }
    if (scenario === 'snapshot-eacces') {
      checkTrue('PAIR-R snapshot-eacces 首错保留且无发布', error?.cause === eacces && error.message.includes('阶段=准备目标') && calls.length === 0)
    } else if (scenario === 'postcheck') {
      checkTrue('PAIR-R postcheck 后验失败：逆序恢复所有已发布件', error?.cause?.message.includes('覆盖后目标未就位')
        && error.message.includes('阶段=覆盖2') && !error.message.includes('恢复失败')
        && JSON.stringify(calls) === JSON.stringify([[first, false], [second, false], [second, true], [first, true]]))
    } else {
      checkTrue('PAIR-R ' + scenario + ' 保留第二次覆盖阶段与原始错误', error?.cause === renameFailure && error.message.includes('阶段=覆盖2'))
    }
    if (scenario === 'restore-fails' || scenario === 'identity-changed') {
      const reason = scenario === 'restore-fails' ? restoreFailure.message : '无法确认是本轮发布'
      checkTrue('PAIR-R ' + scenario + ' 分列恢复失败、保留现场', error?.message.includes('恢复失败')
        && error.message.includes(first) && error.message.includes(reason)
        && readFileSync(first, 'utf8') === (scenario === 'restore-fails' ? 'new plan' : 'external version'))
    } else {
      checkTrue('PAIR-R ' + scenario + ' 第一件还原原字节或缺席', (scenario === 'first-missing' ? !existsSync(first) : readFileSync(first).equals(oldPlan))
        && !error?.message.includes('恢复失败') && !error?.message.includes('清理失败'))
    }
    checkTrue('PAIR-R ' + scenario + ' 第二件原字节保留', readFileSync(second).equals(oldCheck))
  })
}

async function runSaveAbortCases() {
  const root = makeWTemp('save-abort')
  const dir = join(root, '.extra-plan')
  const draftDir = join(dir, 'draft')
  const valid = g3FixtureCases[0][1].spec
  const source = valid.tasks[0].files[0].path
  mkdirSync(dirname(join(root, source)), { recursive: true })
  writeFileSync(join(root, source), 'fixture ' + source + '\n')
  const invalid = structuredClone(valid)
  invalid.tasks[0].files[0].points[0].anchor = 'missing anchor'
  mkdirSync(draftDir, { recursive: true })
  const base = 'abort-fixture'
  const pair = saveContractNamespace.encodeSpecDraft(base, invalid)
  const planDraft = join(draftDir, '方案-' + base + '.md_mid')
  const checkDraft = join(draftDir, '验收-' + base + '.md_mid')
  writeFileSync(planDraft, pair.planText)
  writeFileSync(checkDraft, pair.checklistText)
  const calls = { commit: 0, replace: 0, observed: [], released: 0 }
  const lease = { data: { getState: () => undefined }, [Symbol.dispose]() { calls.released += 1 } }
  let releaseObservation
  let delay = true
  const queryHost = { get(key) {
    if (key === 'sessionQuery') return { observeSession(_id, { signal }) {
      calls.observed.push(signal)
      return delay ? new Promise((resolve) => { releaseObservation = () => resolve(lease) }) : lease
    } }
    if (key === 'workspaceRegistry') return { environments: new Map() }
  } }
  const deps = { savePlanDir: '.extra-plan', getPathContext: () => pathContextForDir(root),
    getAdditionalWorkspaceRoots: (exec) => plugin.additionalWorkspaceRootsForExec(queryHost, exec),
    atomicCommit: (...args) => { calls.commit += 1; return atomicCommitRaw(...args) },
    atomicReplace: (...args) => { calls.replace += 1; return atomicReplaceRaw(...args) },
  }
  const tools = createSaveToolFactories(deps)
  const probe = tools.defineSaveProbe()
  const plan = tools.defineSavePlan()
  const draft = createPlanDraftToolFactories(deps).defineEditPlanDraft()
  const probeArgs = { fileMap: [{ path: source, relation: '取消测试源' }], focusAreas: [], exclusions: [], background: [] }
  const draftArgs = (value) => ({ path: planDraft, edits: [{ jsonPath: 'tasks[0].files[0].points[0].anchor', value }] })
  for (const [label, tool, args] of [
    ['save_probe', probe, probeArgs], ['save_plan 正式提交', plan, { spec: valid }],
    ['save_plan 失败草稿', plan, { spec: invalid }], ['edit_plan_draft 写回', draft, draftArgs('still missing')],
    ['edit_plan_draft 转正', draft, draftArgs('fixture ' + source)],
  ]) {
    for (const preAborted of [true, false]) {
      const controller = new AbortController()
      const reason = new Error('cancelled before commit')
      const before = [calls.observed.length, calls.released]
      releaseObservation = undefined
      if (preAborted) controller.abort(reason)
      const pending = tool.execute(args, { ...execFake(root), signal: controller.signal }).catch((error) => error)
      if (!preAborted) controller.abort(reason)
      releaseObservation?.()
      const result = await pending
      const observed = preAborted ? calls.observed.length === before[0] && calls.released === before[1]
        : calls.observed.length === before[0] + 1 && calls.observed.at(-1) === controller.signal && calls.released === before[1] + 1
      check('SAVE-ABORT ' + label + (preAborted ? ' 预取消' : ' 等待中取消') + ' 原因/观察/提交/替换/原草稿',
        [result === reason, observed, calls.commit, calls.replace, readFileSync(planDraft, 'utf8') === pair.planText, readFileSync(checkDraft, 'utf8') === pair.checklistText],
        [true, true, 0, 0, true, true])
    }
  }
  delay = false
  const run = execFake(root)
  const savedProbe = await probe.execute(probeArgs, run)
  const savedPlan = await plan.execute({ spec: valid }, run)
  const failedPlan = await plan.execute({ spec: invalid }, run).catch((error) => error)
  const savedDraft = await draft.execute(draftArgs('still missing'), run)
  const promoted = await draft.execute(draftArgs('fixture ' + source), run)
  checkTrue('SAVE-ABORT 未取消对照能提交、写回和转正', existsSync(savedProbe.path) && savedPlan.paths.every(existsSync)
    && failedPlan instanceof Error && savedDraft.status === 'saved-with-errors' && promoted.status === 'promoted'
    && promoted.paths.every(existsSync) && calls.commit === 3 && calls.replace === 3 && !existsSync(planDraft) && !existsSync(checkDraft))
}

await runMultiRootMinimalCases()
await runSaveAbortCases()
output.detail('证据范围：mock 注册与普通 Node atomicCommit 仅为本脚本夹具；真实 Host read-only save 及 OS shell/node 阻断均为 NOT-RUN，不计入 PASS。', { always: true })
output.summary(pass, fail, skip > 0 ? { skip } : {})
process.exitCode = fail === 0 ? 0 : 1
