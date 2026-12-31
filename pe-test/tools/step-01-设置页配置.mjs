// 设置页回归：内存 editor/slot/React 夹具、真实测试 Worker 与本机回环 HTTP。
import { createHash } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { createServer } from 'node:http'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import fs from 'node:fs'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createIsolatedEnv, makeFixtureDir } from '../_shared/workspace-paths.mjs'
import { registerHostDeps } from '../_shared/host-deps.mjs'
import { createPathContext } from '../../lib/path-policy.js'
import { createHostPort } from '../../lib/host/port.js'
import { mountPlugin } from '../../lib/host/plugin-mount.js'
import { pruneStateOf } from '../../lib/host/prune-state.js'
import { fileURLToPath } from 'node:url'
import { createOutput, recordTestAnomaly } from '../_shared/test-output.mjs'
import { runInNewContext } from 'node:vm'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { host: true })

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const TARGET_INSTALL_ROOT = typeof process.env.DSH_INSTALL_ROOT === 'string' && process.env.DSH_INSTALL_ROOT.trim() !== ''
  ? process.env.DSH_INSTALL_ROOT.trim()
  : undefined
function firstExistingPath(paths) {
  for (const path of paths) if (existsSync(path)) return path
  return undefined
}
function readHostJson(paths) {
  const path = firstExistingPath(paths)
  if (path === undefined) return undefined
  try { return { path, value: JSON.parse(readFileSync(path, 'utf8')) } } catch { return undefined }
}
function readHostText(paths) {
  const path = firstExistingPath(paths)
  if (path === undefined) return undefined
  try { return { path, value: readFileSync(path, 'utf8') } } catch { return undefined }
}
function hostCandidates(relativePath) {
  if (TARGET_INSTALL_ROOT === undefined) return []
  return [
    join(TARGET_INSTALL_ROOT, relativePath),
    join(TARGET_INSTALL_ROOT, 'node_modules', '@deepseek-ai', 'dsh', relativePath),
  ]
}
// 优先读安装根 node_modules 下的 dsh 清单（真实宿主安装形态），根 package.json 只作后备。
const targetDsh = TARGET_INSTALL_ROOT === undefined
  ? undefined
  : readHostJson([join(TARGET_INSTALL_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'), join(TARGET_INSTALL_ROOT, 'package.json')])
const targetDshLlm = readHostJson([
  ...hostCandidates('node_modules/@deepseek-ai/dsh-llm/package.json'),
  ...hostCandidates('node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-llm/package.json'),
])
const targetSlotMap = readHostText([
  ...hostCandidates('node_modules/@deepseek-ai/dsh-client-ui-plugin-manager/lib/types/client/slot-contract.d.ts'),
  ...hostCandidates('node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-plugin-manager/lib/types/client/slot-contract.d.ts'),
])
const targetConfigForms = readHostText([
  ...hostCandidates('node_modules/@deepseek-ai/dsh-client-ui-settings/lib/types/client/config-form.d.ts'),
  ...hostCandidates('node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-client-ui-settings/lib/types/client/config-form.d.ts'),
])
const OFFICIAL_ROOT = TARGET_INSTALL_ROOT === undefined ? undefined : join(TARGET_INSTALL_ROOT, 'node_modules', '@deepseek-ai', 'dsh')
// 宿主路径候选两种安装形态并存：扁平形态（安装根 node_modules/@deepseek-ai/dsh 直接命中）与嵌套自副本形态
// （node_modules/@deepseek-ai/dsh/node_modules/... 命中），按 hostCandidates 的候选顺序先命中先用。
// INSTALL_ANCHOR：OFFICIAL_ROOT 下存在 package.json 即取它，否则回落到安装根 package.json。
const INSTALL_ANCHOR = OFFICIAL_ROOT === undefined ? undefined : (existsSync(join(OFFICIAL_ROOT, 'package.json')) ? join(OFFICIAL_ROOT, 'package.json') : join(TARGET_INSTALL_ROOT, 'package.json'))


const patchText = readFileSync(join(REPO_ROOT, 'cordis.patch.yml'), 'utf8')
const clientText = readFileSync(join(REPO_ROOT, 'lib/client.js'), 'utf8')
const keys = ['anchoredBootstrap', 'creativeMode', 'toolPresentationMode', 'runcodeCatchGate', 'crossProviderPlannerModel', 'plannerModel', 'plannerPromptSuffix', 'exploreBudget', 'modelProbeTimeoutSeconds', 'otherAgentModel', 'plannerReasoningEffort', 'otherAgentReasoningEffort', 'reviewerUsesPlannerModel']

let pass = 0
let fail = 0
let human = 0
let startSequence = 0
const rootCleanupErrors = []
const output = createOutput({ argv: process.argv.slice(2) })
function check(label, condition, expected = true, actual = condition) {
  if (condition) pass += 1
  else fail += 1
  output.assertion(condition, label, expected, actual)
}
function emitHuman(scope, reason) {
  human += 1
  output.marker('HUMAN', { scope, reason })
}
function checkUnexpected(label, error) {
  check(label, false, '无异常', error instanceof Error ? error.message : String(error))
  for (const item of [error, error?.cause]) {
    if (item !== undefined) output.error(String(item?.stack ?? item))
  }
}

async function withinFixtureDeadline(promise, stage) {
  let timeout
  try {
    return await Promise.race([promise, new Promise((_resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('fixture deadline: ' + stage)), 5000)
    })])
  } finally { clearTimeout(timeout) }
}

const settingsBootstrapFixture = makeFixtureDir({ label: 'settings-bootstrap' })
const settingsEnvKeys = Object.freeze(['DSH_HOME', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CACHE_HOME', 'DSH_EXTRA_PLAN_CAPTURE_DIR', 'DSH_EXTRA_PLAN_REPORT_DIR', 'TEMP', 'TMP', 'TMPDIR', 'DSH_PROFILE'])
const originalBootstrapEnv = Object.fromEntries(settingsEnvKeys.map((key) => [key, process.env[key]]))
const originalTestEnvironment = { DSH_HOME: process.env.DSH_HOME, DSH_PROFILE: process.env.DSH_PROFILE, USERPROFILE: process.env.USERPROFILE, HOME: process.env.HOME }
const settingsIsolatedEnv = createIsolatedEnv({ fixture: settingsBootstrapFixture, extra: { DSH_PROFILE: 'fixture' } })
for (const key of settingsEnvKeys) {
  const value = settingsIsolatedEnv[key]
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}
try { await registerHostDeps() } catch { /* 静态合同仍可执行；宿主缺依赖时运行时项会明确失败 */ }
let patch
const presetSettings = await import('../../lib/preset-settings.js')
const { parsePresetYaml, SETTING_DEFINITIONS } = presetSettings
try { patch = parsePresetYaml(patchText) } catch (error) { console.error('FAIL  patch YAML parse: ' + String(error)); settingsBootstrapFixture.cleanup(); process.exit(1) }
const settingsEntry = await import('dsh-extra-plan/settings')
const { Config } = settingsEntry
const { createLiveConfig } = await import('../../lib/live-config.js')
const { createGateRuntime, GATE_WORD_FIELDS } = await import('../../lib/gate-words.js')
for (const key of settingsEnvKeys) {
  const value = originalBootstrapEnv[key]
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}
// 固定业务夹具输入：不将外层 DSH_HOME 传给隔离场景；显式 raw 用例单独保存并恢复。
delete process.env.DSH_HOME
const descriptorKeys = SETTING_DEFINITIONS.map((definition) => definition.key)
const configDict = Config !== undefined && Config !== null && Config.dict !== undefined && Config.dict !== null ? Config.dict : {}
check('B7-25 公开 settings 入口保留原有必要导出，仅移除行 ID 再导出',
  isDeepStrictEqual(Object.keys(settingsEntry).sort(), ['Config', 'apply', 'inject', 'name']))
const configKeys = Object.keys(configDict)
check('全局 Config 超时时长缺省 3，接受 1 和 30', Config({}).modelProbeTimeoutSeconds.get() === 3 && [1, 30].every(value => Config({ modelProbeTimeoutSeconds: value }).modelProbeTimeoutSeconds.get() === value))
for (const value of [0, 31, 1.5, '3']) {
  let refused = false
  try { Config({ modelProbeTimeoutSeconds: value }) } catch { refused = true }
  check('全局 Config 超时时长拒绝 ' + JSON.stringify(value), refused)
}
const configKeySetMatches = JSON.stringify([...configKeys].sort()) === JSON.stringify([...descriptorKeys].sort())
check('V03 patch 顶层公开 insert 恰一行且稳定 id=dsh-extra-plan-settings', Array.isArray(patch) && patch.length === 1 && Array.isArray(patch[0].insert) && patch[0].insert.length === 1 && patch[0].insert[0].id === 'dsh-extra-plan-settings')


check('V03 descriptor 与 Config 实际字段集合均恰13项且包含十二项热读与一项宿主值', descriptorKeys.length === 13 && configKeys.length === 13 && configKeySetMatches && JSON.stringify([...configKeys].sort()) === JSON.stringify(keys.slice().sort()) && descriptorKeys.includes('toolPresentationMode'))





function slotHasKind(text, name, kind) {
  if (text === undefined) return false
  const start = text.indexOf("'" + name + "'")
  return start >= 0 && text.slice(start, start + 260).includes("kind: '" + kind + "'")
}
if (TARGET_INSTALL_ROOT === undefined) {
  emitHuman("HOST-VERSION", "DSH_INSTALL_ROOT 未提供；真实宿主版本/manifest/SlotMap/ConfigForms 本轮未执行，工作区夹具与静态检查不受此边界覆盖")
} else if (targetDsh === undefined || targetDshLlm === undefined) {
  emitHuman("HOST-VERSION", "DSH_INSTALL_ROOT 缺少可读取的 dsh/dsh-llm manifest，未伪造宿主结论")
} else {
  const dshVersion = targetDsh.value !== null && typeof targetDsh.value === 'object' ? targetDsh.value.version : undefined
  const dshLlmVersion = targetDshLlm.value !== null && typeof targetDshLlm.value === 'object' ? targetDshLlm.value.version : undefined
  console.log('INFO  HOST 真实 manifest dsh=' + String(dshVersion) + ' dsh-llm=' + String(dshLlmVersion) + ' root=' + TARGET_INSTALL_ROOT)
  // 版本门是语义门：以本包 package.json 声明的 peer/semver 范围判定宿主是否被支持，不硬编码版本号。
  let semverModule = null
  try { semverModule = createRequire(join(TARGET_INSTALL_ROOT, 'package.json'))('semver') } catch { semverModule = null }
  let declaredDsh = null
  let declaredLlm = null
  try {
    const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
    declaredDsh = manifest.peerDependencies?.['@deepseek-ai/dsh']
    declaredLlm = manifest.peerDependencies?.['@deepseek-ai/dsh-llm']
  } catch { declaredDsh = null; declaredLlm = null }
  const versionGateOk = typeof declaredDsh === 'string' && typeof declaredLlm === 'string'
    && typeof dshVersion === 'string' && typeof dshLlmVersion === 'string'
    && (semverModule === null
      ? (declaredDsh.split('||').map((part) => part.trim()).includes(dshVersion) && declaredLlm.split('||').map((part) => part.trim()).includes(dshLlmVersion))
      : (semverModule.satisfies(dshVersion, declaredDsh, { includePrerelease: true }) && semverModule.satisfies(dshLlmVersion, declaredLlm, { includePrerelease: true })))
  console.log('INFO  HOST 语义门 declared=' + String(declaredDsh) + ' / ' + String(declaredLlm) + ' actual=' + String(dshVersion) + ' / ' + String(dshLlmVersion) + ' ok=' + String(versionGateOk))
  if (!versionGateOk) {
    emitHuman("HOST-VERSION", "目标宿主版本不满足本包声明的 peer 语义门（未伪造宿主结论）")
  } else if (targetSlotMap === undefined || targetConfigForms === undefined) {
    emitHuman("HOST-CONTRACT", "目标宿主缺少正式插件管理 SlotMap 或 ConfigForms 类型定义")
  } else {
    const slotText = targetSlotMap.value
    const configFormText = targetConfigForms.value
    check('F04 已安装包静态 d.ts SlotMap 声明提供 keyed plugins.bundle.config 与 list plugins.detail.section', slotHasKind(slotText, 'plugins.bundle.config', 'keyed') && slotHasKind(slotText, 'plugins.detail.section', 'list'))
    check('F04 已安装包静态 d.ts ConfigForms 声明提供 get 与 whileServed', configFormText.includes('get<T>(entryId: string)') && configFormText.includes('whileServed(namespaces: readonly string[]'))
  }
}

const gateWords = { routeMain: '甲', routeExecutor: '丁', routePlan: '乙', routeDisagree: '丙', purposeRefine: '己', purposeRedo: '庚' }
const initial = { anchoredBootstrap: true, creativeMode: false, toolPresentationMode: 'native', runcodeCatchGate: false, crossProviderPlannerModel: false, plannerModel: 'stable-model', plannerPromptSuffix: 'suffix', exploreBudget: 19, modelProbeTimeoutSeconds: 3, otherAgentModel: '', plannerReasoningEffort: '', otherAgentReasoningEffort: '', reviewerUsesPlannerModel: false, gateWords }
function makeEditor(config = initial, documentPath = '', options = {}) {
  const layers = options.layers
  const inherited = structuredClone(layers?.inherited ?? {})
  const row = { entry: { options: { id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config: structuredClone(layers === undefined ? config : layers.local ?? inherited) }, fiber: {} }, inherited, override: structuredClone(layers?.local ?? {}) }
  const state = { rows: [row], edits: [], callbackInputs: [], beforeEdit: undefined }
  const persistDocument = documentPath !== '' && existsSync(documentPath)
  const persist = (local) => {
    if (persistDocument) writeFileSync(documentPath, JSON.stringify([{ id: row.entry.options.id, name: row.entry.options.name, ...(local === undefined ? {} : { config: local }) }]), 'utf8')
  }
  persist(layers === undefined ? row.entry.options.config : layers.local)
  return {
    state,
    documentPath,
    profileContext: options.profileContext,
    dshHomePath: options.dshHomePath,
    configuration: () => state.rows.map((item) => item === row ? {
      ...item,
      inherited: structuredClone(item.inherited),
      // 不分层的老夹具把整个 config 作为本地事实；分层夹具必须从独立的覆写取值。
      override: structuredClone(layers === undefined ? item.entry.options.config ?? {} : item.override),
    } : item),
    edit: async (entry, change) => {
      const current = state.rows.find((item) => item.entry === entry)
      if (current === undefined) throw new Error('entry disappeared')
      if (layers !== undefined) {
        if (state.beforeEdit !== undefined) state.beforeEdit(current, persist)
        state.callbackInputs.push({ current: structuredClone(entry.options.config), inherited: structuredClone(current.inherited), override: structuredClone(current.override) })
      }
      const next = change(structuredClone(entry.options.config), current.inherited)
      // 宿主按整组覆写，Loader 原始 config 不自动合并继承层。
      entry.options.config = next
      if (layers !== undefined) current.override = structuredClone(next)
      persist(next)
      state.edits.push({ id: entry.options.id, next: structuredClone(next) })
    },
  }
}
async function start(editor, options = {}) {
  const sequence = ++startSequence
  const policies = []
  const lifecycle = { cleanup: undefined, update: undefined, operation: undefined, operationOptions: undefined, operationOffs: 0 }
  const rootCleanups = []
  let rootDisposePromise
  const disposeRoot = () => {
    if (rootDisposePromise !== undefined) return rootDisposePromise
    rootDisposePromise = (async () => {
      try {
        for (const cleanup of rootCleanups) if (typeof cleanup === 'function') await cleanup()
      } catch (error) {
        rootCleanupErrors.push(error)
        throw error
      }
    })()
    return rootDisposePromise
  }
  const trace = Array.isArray(options.trace) ? options.trace : []
  const getCalls = []
  const injectRequests = []
  const mode = options.hostProxyMode || 'normal-injection'
  const matrixStats = options.matrixStats
  const proxy = {
    outerDirectError: undefined,
    getCalls,
    injectRequests,
    getResult: undefined,
    childServiceIdentity: 'missing',
  }
  const childForInjection = () => {
    const childTarget = {
      ...(mode === 'child-missing-configEditor' ? {} : { configEditor: editor }),
      // 注入子作用域的服务读取口：lib/host/port 的三个服务读取族一律走 child.get(name)；
      // 缺 configEditor 时按「服务不存在」返回 undefined。
      get: (name) => {
        if (name === 'configEditor') {
          if (mode === 'child-missing-configEditor') { trace.push('child-configEditor-missing'); return undefined }
          return editor
        }
        if (name === 'profileContext') return profileContext
        return undefined
      },
      on: (event, callback, listenerOptions) => {
        if (event === 'plugin-manager/operation') {
          lifecycle.operation = callback
          lifecycle.operationOptions = listenerOptions
          return () => { lifecycle.operation = undefined; lifecycle.operationOffs += 1 }
        }
        if (event !== 'internal/update') return undefined
        lifecycle.update = callback
        trace.push('child-on-internal/update')
        return () => { lifecycle.update = undefined; trace.push('child-cleanup') }
      },
      // 宿主 ctx.plugin(plugin, config) 同步交出可释放句柄（fiber），等待语义落在句柄 dispose 上；
      // fixture 必须同形——登记点返回 Promise 会被 host 层判成「宿主未返回可释放句柄」。
      plugin: (...args) => {
        if (matrixStats !== undefined) matrixStats.register += 1
        trace.push('adapter-start')
        let fiber
        try {
          fiber = typeof options.plugin === 'function' ? options.plugin(...args) : { dispose: async () => {} }
        } catch (error) {
          trace.push(options.adapterFailureEvent || 'adapter-rejected')
          throw error
        }
        // 适配器工厂为异步时只影响释放时机：登记不等它，释放时才等装载结果（与宿主 fiber 同口径）。
        const settled = Promise.resolve(fiber).then((resolved) => {
          trace.push('adapter-resolved')
          return resolved
        }, (error) => {
          trace.push(options.adapterFailureEvent || 'adapter-rejected')
          throw error
        })
        settled.catch(() => {})
        return {
          dispose: async () => {
            if (matrixStats !== undefined) matrixStats.dispose += 1
            const resolved = await settled
            if (resolved !== undefined && typeof resolved.dispose === 'function') await resolved.dispose()
          },
        }
      },
      effect: (fn) => { lifecycle.cleanup = fn(); return lifecycle.cleanup },
    }
    if (mode !== 'child-missing-configEditor') proxy.childServiceIdentity = childTarget.configEditor === editor ? 'same-editor' : 'missing'
    if (mode !== 'child-missing-configEditor') return childTarget
    return new Proxy(childTarget, {
      get(target, property, receiver) {
        if (property === 'configEditor') {
          trace.push('child-configEditor-missing')
          throw new Error('cannot get property "configEditor" without inject')
        }
        return Reflect.get(target, property, receiver)
      },
    })
  }
  const documentPath = editor !== undefined && typeof editor.documentPath === 'string' ? editor.documentPath : ''
  const profileContext = options.profileContext !== undefined
    ? options.profileContext
    : editor !== undefined && editor !== null ? editor.profileContext : undefined
  const explicitHome = options.dshHomePath !== undefined
    ? options.dshHomePath
    : editor !== undefined && editor !== null ? editor.dshHomePath : undefined
  const targetCtx = {
    root: options.rootIdentity === undefined || options.rootIdentity === null ? {} : options.rootIdentity,
    fiber: { uid: 'settings-test' },
    get: (name) => {
      if (name === 'configEditor') {
        getCalls.push({ name, result: editor === undefined ? 'undefined' : 'editor' })
        trace.push('ctx.get:configEditor')
        proxy.getResult = editor === undefined ? 'undefined' : 'editor'
        return editor
      }
      if (name === 'profileContext') return profileContext
      if (name === 'dshHomePath') {
        if (typeof explicitHome === 'function') return explicitHome
        if (typeof explicitHome === 'string') return () => explicitHome
        return undefined
      }
      // appReady 分支探针：返回 options.appReady（未传即 undefined），不写入 getCalls/trace，避免影响既有断言计数。
      if (name === 'appReady') return options.appReady
      getCalls.push({ name, result: 'undefined' })
      return undefined
    },
    inject(deps, callback) {
      const name = deps[0]
      const request = { deps: [...deps], outcome: 'requested' }
      injectRequests.push(request)
      trace.push('inject:' + name)
      // 三个固定注入子作用域都补 get(name)：lib/host/port 的服务读取族先走 child.get，成员属性保留同值（旧读取口）。
      if (name === 'loader') {
        const loaderService = { builtins: Object.hasOwn(options, 'loaderBuiltins') ? options.loaderBuiltins : {} }
        request.outcome = 'callback'
        callback({ get: (key) => key === 'loader' ? loaderService : undefined, loader: loaderService, effect: (fn) => fn() })
        return
      }
      if (name === 'settings') {
        const settingsService = { configure: (policy, owner) => { policies.push({ policy, owner }); return () => {} } }
        request.outcome = 'callback'
        callback({ get: (key) => key === 'settings' ? settingsService : undefined, settings: settingsService, effect: (fn) => fn() })
        return
      }
      if (name === 'webServer') {
        const webServerService = { register: () => () => {} }
        request.outcome = 'callback'
        callback({ get: (key) => key === 'webServer' ? webServerService : undefined, webServer: webServerService, effect: (fn) => fn() })
        return
      }
      if (name === 'configEditor') {
        if (options.mount !== true) { request.outcome = 'not-mounted'; return }
        if (mode === 'inject-throws') {
          request.outcome = 'error=inject-error'
          trace.push('inject-error')
          throw new Error('inject-error')
        }
        if (mode === 'get-only/no-op-inject') {
          request.outcome = 'no-op-inject'
          trace.push('mount=NOT-RUN')
          return
        }
        const child = childForInjection()
        request.outcome = mode === 'child-missing-configEditor' ? 'callback-child-missing' : 'callback'
        trace.push('inject-callback')
        callback(child)
        return
      }
      throw new Error('unexpected inject ' + deps.join(','))
    },
    effect: options.rootEffectMode === 'missing' ? undefined : (fn) => {
      const cleanup = fn()
      rootCleanups.push(cleanup)
      return options.rootEffectMode === 'returns-undefined' ? undefined : cleanup
    },
  }
  proxy.readViaGet = () => targetCtx.get('configEditor')
  const ctx = new Proxy(targetCtx, {
    get(target, property, receiver) {
      if (property === 'configEditor') {
        const error = new Error('cannot get property "configEditor" without inject')
        proxy.outerDirectError = error.message
        trace.push('outer-configEditor-error')
        throw error
      }
      return Reflect.get(target, property, receiver)
    },
  })
  try { void ctx.configEditor } catch {}
  const settingsModule = options.settingsModule === undefined ? await import('../../lib/settings.js') : options.settingsModule
  let applyError
  try {
    settingsModule.apply(ctx)
  } catch (error) {
    applyError = error
    if (options.allowApplyError !== true) {
      let cleanupError
      try { await disposeRoot() } catch (errorDuringCleanup) { cleanupError = errorDuringCleanup }
      if (cleanupError !== undefined && error !== null && typeof error === 'object') error.cleanupError = cleanupError
      throw error
    }
  }
  proxy.applyError = applyError === undefined ? undefined : String(applyError && applyError.message || applyError)
  if (applyError !== undefined) {
    await disposeRoot()
    return { lifecycle, proxy, applyError, disposeRoot }
  }
  const policyAutos = policies.map(({ policy }) => policy?.auto)
  check('V03 apply [' + (options.caseId ?? mode) + ' #' + sequence + '] 注册单一 settings policy 且 auto:false',
    policyAutos.length === 1 && policyAutos[0] === false, { count: 1, auto: [false] }, { count: policyAutos.length, auto: policyAutos })
  const server = {
    close: (callback) => {
      disposeRoot().then(() => {
        if (typeof callback === 'function') callback()
      }, (cleanupError) => {
        proxy.rootCleanupError = cleanupError
        trace.push('root-cleanup-error')
        if (typeof callback === 'function') callback(cleanupError)
      })
    },
  }
  return { server, lifecycle, proxy, disposeRoot }
}

const TEST_ENV_KEYS = Object.freeze(['DSH_HOME', 'DSH_PROFILE', 'USERPROFILE', 'HOME'])
function restoreEnvironment(snapshot) {
  for (const key of TEST_ENV_KEYS) {
    if (snapshot[key] === undefined) delete process.env[key]
    else process.env[key] = snapshot[key]
  }
}
function makeWRoot(label) { return makeFixtureDir({ label }).root }

const testEnvironment = originalTestEnvironment




function makeSyncFixture() {
  const fixture = makeFixtureDir({ label: 'settings-sync' })
  const root = fixture.root
  const webDir = join(root, 'profiles', 'web')
  mkdirSync(webDir, { recursive: true })
  const webPatch = join(webDir, 'cordis.patch.yml')
  writeFileSync(webPatch, '# web fixture\n- id: web-fixture\n  name: web\n', 'utf8')
  const webProfileContext = { home: root, dir: webDir, patchPath: webPatch, name: 'web', startedBundles: [] }
  if (INSTALL_ANCHOR !== undefined) {
    webProfileContext.installAnchor = INSTALL_ANCHOR
  }
  return {
    root,
    home: root,
    dir: webDir,
    patchPath: webPatch,
    name: 'web',
    startedBundles: [],
    webDir,
    webPatch,
    fixture,
    webProfileContext,
    profileContext: webProfileContext,
    pathContext: createPathContext({ hostDataRoot: root }),
  }
}
const FS_PROBE_METHODS = Object.freeze(['accessSync', 'statSync', 'lstatSync', 'realpathSync', 'readdirSync', 'readFileSync', 'existsSync', 'openSync', 'writeFileSync', 'createReadStream', 'createWriteStream', 'mkdirSync', 'copyFileSync', 'renameSync', 'unlinkSync'])
const META_READ_METHODS = new Set(['accessSync', 'existsSync', 'statSync', 'lstatSync', 'realpathSync'])
function probePath(value) {
  if (value instanceof URL) return value.protocol === 'file:' ? fileURLToPath(value) : undefined
  if (Buffer.isBuffer(value)) return resolve(value.toString())
  return typeof value === 'string' ? resolve(value) : undefined
}
function pathUnder(value, root, paths = { relative, isAbsolute, sep }) {
  const child = paths.relative(root, value)
  return child === '' || (child !== '..' && !child.startsWith('..' + paths.sep) && !paths.isAbsolute(child))
}
function createFsAccessProbe(entries) {
  const roots = entries.map(({ name, root }) => ({ name, root: resolve(root) }))
  const counts = Object.fromEntries(roots.map(({ name }) => [name, 0]))
  const originals = new Map()
  const capture = new AsyncLocalStorage()
  let installed = false
  const record = (method, index, value) => {
    let path
    try { path = probePath(value) } catch {}
    const matches = path === undefined ? [] : roots.filter((entry) => pathUnder(path, entry.root))
    for (const entry of matches) counts[entry.name] += 1
    const tier = matches.length > 0 ? 'fixture' : path !== undefined && META_READ_METHODS.has(method)
      && roots.some((entry) => pathUnder(entry.root, path)) ? 'ancestor-metadata' : 'outside'
    capture.getStore()?.push({ method, index, path: path ?? null, tier })
  }
  const restore = () => {
    if (!installed) return
    for (const [name, original] of originals) fs[name] = original
    syncBuiltinESMExports()
    installed = false
  }
  const install = () => {
    if (installed) throw new Error('fs probe already installed')
    originals.clear()
    try {
      for (const name of FS_PROBE_METHODS) {
        const original = fs[name]
        originals.set(name, original)
        const pathIndexes = name === 'copyFileSync' || name === 'renameSync' ? [0, 1] : [0]
        fs[name] = Object.assign((...args) => {
          for (const index of pathIndexes) record(name, index, args[index])
          return original(...args)
        }, original)
        if (typeof original.native === 'function') fs[name].native = (...args) => {
          record(name, 0, args[0])
          return original.native(...args)
        }
      }
      syncBuiltinESMExports()
      installed = true
    } catch (error) {
      for (const [name, original] of originals) fs[name] = original
      syncBuiltinESMExports()
      throw error
    }
  }
  return { install, restore, count: (name) => counts[name] || 0, capture: (log, fn) => capture.run(log, fn) }
}
const syncValues = { anchoredBootstrap: false, creativeMode: true, toolPresentationMode: 'ptc', runcodeCatchGate: true, crossProviderPlannerModel: true, plannerModel: 'planner-sync-test', plannerPromptSuffix: 'sync-suffix-test', exploreBudget: 37, modelProbeTimeoutSeconds: 5, otherAgentModel: 'other-sync-test', plannerReasoningEffort: 'sync-planner-effort', otherAgentReasoningEffort: 'sync-other-effort', reviewerUsesPlannerModel: true }
const syncGateWords = { routeMain: '甲', routeExecutor: '丁', routePlan: '乙', routeDisagree: '丙', purposeRefine: '己', purposeRedo: '庚' }





const liveRoot = makeWRoot('settings-live-config')
const liveDir = join(liveRoot, 'profiles', 'web')
mkdirSync(liveDir, { recursive: true })
const livePath = join(liveDir, 'cordis.patch.yml')
const liveCapability = (name) => ({ name, path: livePath, type: 'file', purpose: 'config-editor', access: 'read' })
const hotKeys = ['anchoredBootstrap', 'creativeMode', 'runcodeCatchGate', 'crossProviderPlannerModel', 'plannerModel', 'plannerPromptSuffix', 'exploreBudget', 'modelProbeTimeoutSeconds', 'otherAgentModel', 'plannerReasoningEffort', 'otherAgentReasoningEffort', 'reviewerUsesPlannerModel']
const hotNext = { anchoredBootstrap: true, creativeMode: false, runcodeCatchGate: false, crossProviderPlannerModel: false, plannerModel: 'hot-model', plannerPromptSuffix: 'hot-suffix', exploreBudget: 47, modelProbeTimeoutSeconds: 7, otherAgentModel: 'hot-other', plannerReasoningEffort: 'hot-planner-effort', otherAgentReasoningEffort: 'hot-other-effort', reviewerUsesPlannerModel: false }
const liveMatrixRoot = makeWRoot('settings-live-config-matrix')
const liveMatrixWarnings = []
const liveMatrixWarn = console.warn
try {
  const liveMatrixDir = join(liveMatrixRoot, 'profiles', 'web')
  mkdirSync(liveMatrixDir, { recursive: true })
  let liveMatrixPath = join(liveMatrixDir, 'cordis.patch.yml')
  const liveMatrixPathContext = createPathContext({ workspaceRoot: liveMatrixRoot })
  writeFileSync(liveMatrixPath, JSON.stringify([{ id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config: { ...syncValues } }]), 'utf8')
  console.warn = (...args) => liveMatrixWarnings.push(args.map(String).join(' '))
  const liveMatrixConfig = createLiveConfig({ resolveDocumentTarget: () => ({ kind: 'workspace', path: liveMatrixPath }), getPathContext: () => liveMatrixPathContext, fallbackDefaults: syncValues })
  let matrixHotReadOk = true
  for (const key of hotKeys) {
    const next = { ...syncValues, [key]: hotNext[key] }
    liveMatrixPath = join(liveMatrixDir, 'cordis.patch.' + key + '.yml')
    writeFileSync(liveMatrixPath, JSON.stringify([{ id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config: next }]), 'utf8')
    if (!Object.is(liveMatrixConfig.get(key, { session: { header: { cwd: liveMatrixRoot } } }), hotNext[key])) matrixHotReadOk = false
  }
  liveMatrixPath = join(liveMatrixDir, 'cordis.patch.missing.yml')
  const matrixFallback = Object.fromEntries(hotKeys.map((key) => [key, liveMatrixConfig.get(key, { session: { header: { cwd: liveMatrixRoot } } })]))
  const matrixFallbackOk = hotKeys.every((key) => Object.is(matrixFallback[key], syncValues[key]))
  const matrixWarningsAfterMissing = liveMatrixWarnings.length
  liveMatrixPath = join(liveMatrixDir, 'cordis.patch.recovered.yml')
  writeFileSync(liveMatrixPath, JSON.stringify([{ id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config: { ...syncValues, ...hotNext } }]), 'utf8')
  const matrixRecovered = Object.fromEntries(hotKeys.map((key) => [key, liveMatrixConfig.get(key, { session: { header: { cwd: liveMatrixRoot } } })]))
  const matrixRecoveredOk = hotKeys.every((key) => Object.is(matrixRecovered[key], hotNext[key]))
  check('G5 A可读→B缺失→B可读：12项回退/恢复且缺失最多一次告警', matrixHotReadOk && matrixFallbackOk && matrixRecoveredOk && matrixWarningsAfterMissing === 1 && liveMatrixWarnings.length === 1)
} finally {
  console.warn = liveMatrixWarn
  rmSync(liveMatrixRoot, { recursive: true, force: true })
}
const liveValues = { ...syncValues, ...hotNext }
writeFileSync(livePath, JSON.stringify([{ id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config: liveValues }]), 'utf8')
const liveBytes = readFileSync(livePath)
const liveStamp = () => {
  const info = statSync(livePath, { bigint: true })
  return { dev: String(info.dev), ino: String(info.ino), size: String(info.size), mtime: String(info.mtimeNs), ctime: String(info.ctimeNs) }
}
const liveOriginalStamp = liveStamp()
const liveBytesSha256 = createHash('sha256').update(liveBytes).digest('hex')
const liveResolvedPath = resolve(livePath)
const liveOriginalReadFileSync = fs.readFileSync
let liveReadCount = 0
fs.readFileSync = (...args) => {
  if (typeof args[0] === 'string' && resolve(args[0]) === liveResolvedPath) liveReadCount += 1
  return liveOriginalReadFileSync(...args)
}
syncBuiltinESMExports()
const liveWarnings = []
const liveWarn = console.warn
console.warn = (...args) => liveWarnings.push(args.map(String).join(' '))
let liveCapabilityName = 'profilePatch'
let livePathContext = createPathContext({ hostCapabilities: [liveCapability('profilePatch'), liveCapability('editorDocument')] })
const readHotValues = (liveConfig) => Object.fromEntries(hotKeys.map((key) => [key, liveConfig.get(key, { session: { header: { cwd: liveRoot } } })]))
const hotValuesEqual = (values, expected) => hotKeys.every((key) => Object.is(values[key], expected[key]))
try {
  const liveConfig = createLiveConfig({ resolveDocumentTarget: () => ({ kind: 'host', path: livePath, capability: liveCapabilityName }), getPathContext: () => livePathContext, fallbackDefaults: syncValues })
  const initialValues = readHotValues(liveConfig)
  const readsAfterInitial = liveReadCount
  const sameIdentityValues = readHotValues(liveConfig)
  const readsAfterSameIdentity = liveReadCount
  liveCapabilityName = 'editorDocument'
  const capabilityChangedValues = readHotValues(liveConfig)
  const readsAfterCapabilityChange = liveReadCount
  const sameCapabilityValues = readHotValues(liveConfig)
  const readsAfterSameCapability = liveReadCount
  livePathContext = createPathContext({ workspaceRoot: liveRoot })
  const revokedValues = readHotValues(liveConfig)
  const readsAfterRevoke = liveReadCount
  livePathContext = createPathContext({ hostCapabilities: [liveCapability('editorDocument')] })
  const restoredValues = readHotValues(liveConfig)
  const readsAfterRestore = liveReadCount
  const readCountsOk = readsAfterInitial === 1 && readsAfterSameIdentity === 1 && readsAfterCapabilityChange === 2 && readsAfterSameCapability === 2 && readsAfterRevoke === 2 && readsAfterRestore === 3
  const bytesUnchanged = liveOriginalReadFileSync(livePath).equals(liveBytes)
  const stampUnchanged = isDeepStrictEqual(liveOriginalStamp, liveStamp())
  const sameIdentityOk = hotValuesEqual(initialValues, hotNext) && hotValuesEqual(sameIdentityValues, hotNext) && sameIdentityValues.reviewerUsesPlannerModel === initialValues.reviewerUsesPlannerModel
  const capabilityChangedOk = hotValuesEqual(capabilityChangedValues, hotNext) && hotValuesEqual(sameCapabilityValues, hotNext)
  const revokedOk = hotValuesEqual(revokedValues, syncValues) && hotKeys.some((key) => !Object.is(revokedValues[key], hotNext[key]))
  const restoredOk = hotValuesEqual(restoredValues, hotNext)
  const evidence = { path: livePath, bytesSha256: liveBytesSha256, bytes: liveBytes.length, stamp: liveOriginalStamp, reads: { initial: readsAfterInitial, sameIdentity: readsAfterSameIdentity, capabilityChange: readsAfterCapabilityChange, sameCapability: readsAfterSameCapability, revoke: readsAfterRevoke, restore: readsAfterRestore }, warnings: liveWarnings.length, values: { initial: initialValues, capabilityChanged: capabilityChangedValues, revoked: revokedValues, restored: restoredValues } }
  output.structured('G5_LIVE_CONFIG_EVIDENCE', evidence, { path: livePath, bytes: liveBytes.length, stamp: liveOriginalStamp, reads: evidence.reads, warningCount: liveWarnings.length }, { failure: !(readCountsOk && bytesUnchanged && stampUnchanged && sameIdentityOk && capabilityChangedOk && revokedOk && restoredOk) })
  check('G5 12热读键同路径同stamp能力切换/撤权/恢复、真实read计数且字节stamp不变', readCountsOk && bytesUnchanged && stampUnchanged && sameIdentityOk && capabilityChangedOk && revokedOk && restoredOk && liveWarnings.length === 1)
} finally {
  fs.readFileSync = liveOriginalReadFileSync
  syncBuiltinESMExports()
  console.warn = liveWarn
}
// G6：缺键仍装载并回填；完整 canonical 行仅改变一个字段时单独验证装载期拒绝。
const g6Root = makeWRoot('settings-boot-missing-key')
const g6PathContext = createPathContext({ workspaceRoot: g6Root })
const g6Dir = join(g6Root, 'profiles', 'web')
mkdirSync(g6Dir, { recursive: true })
const g6MissingPath = join(g6Dir, 'cordis.patch.yml')
const g6Config = { ...syncValues }
delete g6Config.reviewerUsesPlannerModel
delete g6Config.modelProbeTimeoutSeconds
writeFileSync(g6MissingPath, JSON.stringify([{ id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config: g6Config }]), 'utf8')
const g6Warnings = []
const g6Warn = console.warn
console.warn = (...args) => g6Warnings.push(args.map(String).join(' '))
try {
  let bootActual
  try {
    const g6Live = createLiveConfig({ resolveDocumentTarget: () => ({ kind: 'workspace', path: g6MissingPath }), getPathContext: () => g6PathContext, fallbackDefaults: { ...syncValues, modelProbeTimeoutSeconds: undefined } })
    bootActual = { reviewer: g6Live.reviewerUsesPlannerModel, timeout: g6Live.modelProbeTimeoutSeconds, warnings: g6Warnings.length }
  } catch (error) { bootActual = { error: String(error?.message ?? error) } }
  const bootExpected = { reviewer: true, timeout: 3, warnings: 1 }
  check('G6 settings 行缺新键仍能装载、回填且告警一次', isDeepStrictEqual(bootActual, bootExpected), bootExpected, bootActual)
  for (const [key, value] of [[null, null], ['plannerModel', 12345], ['modelProbeTimeoutSeconds', 31]]) {
    const config = key === null ? { ...syncValues } : { ...syncValues, [key]: value }
    const documentPath = join(g6Dir, 'cordis.patch.' + (key ?? 'valid') + '.yml')
    writeFileSync(documentPath, JSON.stringify([{ id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config }]), 'utf8')
    let message = ''
    try {
      createLiveConfig({ resolveDocumentTarget: () => ({ kind: 'workspace', path: documentPath }), getPathContext: () => g6PathContext, fallbackDefaults: syncValues })
    } catch (error) { message = String(error?.message ?? error) }
    if (key === null) check('G6 合法 canonical 行能装载', message === '', '无错误', message)
    else check('G6 单独拒绝非法 ' + key, message.includes('settings 行校验失败') && message.includes(key), 'settings 行校验失败：' + key, message)
  }
} finally {
  console.warn = g6Warn
  rmSync(g6Root, { recursive: true, force: true })
}

function checkLiveReadRetry(phase) {
  const root = makeWRoot('settings-read-retry-' + phase)
  const file = join(root, 'cordis.patch.yml')
  const filePath = resolve(file)
  const context = createPathContext({ workspaceRoot: root })
  const saveBudget = (exploreBudget) => writeFileSync(file, JSON.stringify([
    { id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config: { ...syncValues, exploreBudget } },
  ]), 'utf8')
  const fileVersion = () => {
    const { dev, ino, size, mtimeNs, ctimeNs } = statSync(file, { bigint: true })
    return { dev, ino, size, mtimeNs, ctimeNs }
  }
  const originalRead = fs.readFileSync
  const originalUptime = process.uptime
  const originalWarn = console.warn
  let time = 100
  let reads = 0
  let failures = phase === 'boot' ? 2 : 0
  const warnings = []
  try {
    saveBudget(phase === 'boot' ? 9 : 60)
    fs.readFileSync = (...args) => {
      if (typeof args[0] === 'string' && resolve(args[0]) === filePath) {
        reads += 1
        if (failures > 0) {
          failures -= 1
          throw Object.assign(new Error('fixture transient read failure'), { code: 'EBUSY' })
        }
      }
      return originalRead(...args)
    }
    syncBuiltinESMExports()
    process.uptime = () => time
    console.warn = (...args) => warnings.push(args.map(String).join(' '))
    const live = createLiveConfig({ configPath: file, pathContext: context, fallbackDefaults: syncValues })
    if (phase === 'refresh') {
      check('G7 refresh first caches the old on-disk value', live.exploreBudget === 60 && reads === 1)
      saveBudget(9)
      failures = 2
    }
    const observedVersion = fileVersion()
    const observedBytes = originalRead(file)
    const record = (seconds) => {
      time = seconds
      return [live.exploreBudget, reads]
    }
    const offset = phase === 'boot' ? 0 : 1
    const fallback = syncValues.exploreBudget
    const actual = [100, 100.5, 101, 101.5, 102, 110].map(record)
    const expected = [[fallback, 1], [fallback, 1], [fallback, 2], [fallback, 2], [9, 3], [9, 3]]
      .map(([value, count]) => [value, count + offset])
    const fixtureUnchanged = isDeepStrictEqual(observedVersion, fileVersion()) && observedBytes.equals(originalRead(file))
    const retryOk = isDeepStrictEqual(actual, expected) && fixtureUnchanged && warnings.length === 1
    const evidence = { phase, expected, actual, fixtureUnchanged, warnings: warnings.length }
    output.structured('G7_LIVE_READ_RETRY_EVIDENCE', evidence, evidence, { failure: !retryOk })
    check('G7 ' + phase + ' failed read cools down and retries same bytes/stamp; success is cached', retryOk)
    if (phase === 'refresh') {
      saveBudget(222)
      failures = 1
      const readsBefore = reads
      const failed = record(120)
      saveBudget(5)
      const newVersion = record(120)
      check('G7 newer file version bypasses obsolete cooldown',
        isDeepStrictEqual([failed, newVersion], [[fallback, readsBefore + 1], [5, readsBefore + 2]]))
    }
  } finally {
    fs.readFileSync = originalRead
    syncBuiltinESMExports()
    process.uptime = originalUptime
    console.warn = originalWarn
    rmSync(root, { recursive: true, force: true })
  }
}
checkLiveReadRetry('boot')
checkLiveReadRetry('refresh')
const generatedDefinition = parsePresetYaml(readFileSync(join(REPO_ROOT, 'assets/presets/extra-plan/preset-definition.generated.yml'), 'utf8'))
const restartRows = generatedDefinition.plugins || []
const restartWeb = restartRows.find((row) => row && row.id === 'tool-web')
const restartPresentation = restartRows.find((row) => row && (row.id === 'tool-executor-native' || row.id === 'tool-executor-ptc'))
// 热读键集合取 settings contract 的 EXTRA_PLAN 组（12 项）；toolPresentationMode 属装载期宿主行投影。
const restartHotKeys = presetSettings.EXTRA_PLAN_SETTING_DEFINITIONS.map((item) => item.key)
const restartOk = restartWeb !== undefined && restartWeb.config !== undefined && restartWeb.config.fetch === true && restartPresentation !== undefined && restartPresentation.config === undefined &&
  restartHotKeys.length === 12 && !restartHotKeys.includes('toolPresentationMode')
check('RESTART_1_DEFINITION_PROJECTION_REMAINS_LOAD_TIME', restartOk)
const oldRuntime = createGateRuntime(syncGateWords)
const restartGate = Object.fromEntries(GATE_WORD_FIELDS.map((item, index) => [item.field, '重词' + index]))
const nextRuntime = createGateRuntime(restartGate)
check('GATEWORDS_FULL_SYNC_RESTART_SEMANTICS', oldRuntime.words.routeMain === syncGateWords.routeMain && nextRuntime.words.routeMain === restartGate.routeMain && oldRuntime.words.routeMain !== nextRuntime.words.routeMain)
emitHuman("RESTART-AND-GATEWORDS", "真实 Harness 重启、旧词拒绝与非法词按同口径回落资产默认需部署后复测")
rmSync(liveRoot, { recursive: true, force: true })


function makeClientHarness(snapshot, outcome = true, failBundleConfig = false, savingInitial = false, options = {}) {
  let definition
  const registrations = []
  const injectionDisposers = {}
  const injectionRecords = {}
  const cleanups = []
  const states = []
  const renderStats = { bundleRenders: 0, formRenders: 0, detailRenders: 0, effectRuns: 0, effectCleanups: 0, postUnmountSetState: 0 }
  const registerCalls = {}
  const registerDisposeCounts = {}
  let registrationDisposals = 0
  let styleAppends = 0
  let styleRemoves = 0
  let currentRunner
  let surfaceEffectRecord
  const controllerState = { snapshot: structuredClone(snapshot) }
  const listeners = new Set()
  let subscribeCount = 0
  let unsubscribeCount = 0
  let notificationCount = 0
  let recoveryReadAttempts = 0
  const calls = []
  const fetchCalls = []
  const localeRegisters = []
  const configFormGets = []
  const configFormServes = []
  const slotInjectCalls = []
  const slotRegisterCalls = []

  function sameDeps(left, right) {
    if (left === undefined || right === undefined) return false
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    return left.every((value, index) => Object.is(value, right[index]))
  }
  function createRunner(name) {
    const runner = {
      name,
      slots: [],
      hookIndex: 0,
      pendingEffects: [],
      dirty: false,
      mounted: true,
      renderCount: 0,
      render(fn, props) {
        if (!runner.mounted) return undefined
        runner.dirty = false
        runner.hookIndex = 0
        runner.pendingEffects = []
        runner.renderCount += 1
        renderStats[name === 'bundle' ? 'bundleRenders' : name === 'form' || name === 'detail-form' ? 'formRenders' : 'detailRenders'] += 1
        const previous = currentRunner
        currentRunner = runner
        let result
        try { result = fn(props) } finally { currentRunner = previous }
        for (const pending of runner.pendingEffects) {
          const slot = runner.slots[pending.index]
          if (typeof slot.cleanup === 'function') { slot.cleanup(); slot.cleanup = undefined; renderStats.effectCleanups += 1 }
          const cleanup = pending.fn()
          slot.cleanup = typeof cleanup === 'function' ? cleanup : undefined
          renderStats.effectRuns += 1
        }
        return result
      },
      useState(initialValue) {
        const index = runner.hookIndex++
        let slot = runner.slots[index]
        if (slot === undefined) {
          let value = typeof initialValue === 'function' ? initialValue() : initialValue
          if (value === false && savingInitial === true && (runner.name === 'form' || runner.name === 'detail-form')) value = true
          slot = { kind: 'state', value }
          runner.slots[index] = slot
        }
        const holder = {}
        Object.defineProperty(holder, 'value', { get: () => slot.value })
        states.push(holder)
        const setValue = (next) => {
          if (!runner.mounted) { renderStats.postUnmountSetState += 1; return }
          slot.value = typeof next === 'function' ? next(slot.value) : next
          runner.dirty = true
        }
        return [slot.value, setValue]
      },
      useRef(initialValue) {
        const index = runner.hookIndex++
        return runner.slots[index] ??= { current: initialValue }
      },
      useEffect(fn, deps) {
        const index = runner.hookIndex++
        let slot = runner.slots[index]
        const changed = slot === undefined || !sameDeps(slot.deps, deps)
        if (slot === undefined) { slot = { kind: 'effect', deps: undefined, cleanup: undefined }; runner.slots[index] = slot }
        slot.deps = Array.isArray(deps) ? deps.slice() : undefined
        if (changed) runner.pendingEffects.push({ index, fn })
      },
      unmount() {
        if (!runner.mounted) return
        runner.mounted = false
        for (const slot of runner.slots) {
          if (slot !== undefined && typeof slot.cleanup === 'function') { slot.cleanup(); slot.cleanup = undefined; renderStats.effectCleanups += 1 }
        }
      },
    }
    return runner
  }
  const detailRunner = createRunner('detail')
  const detailFormRunner = createRunner('detail-form')
  let panelRunner
  let panelKey
  const modelRunners = new Map()
  let modelCatalogCalls = 0
  const fakeReact = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) { return { type, props: props || {}, children } },
    useState(initialValue) {
      if (currentRunner === undefined) throw new Error('useState outside component runner')
      return currentRunner.useState(initialValue)
    },
    useRef(initialValue) { return currentRunner.useRef(initialValue) },
    useEffect(fn, deps) {
      if (currentRunner === undefined) throw new Error('useEffect outside component runner')
      return currentRunner.useEffect(fn, deps)
    },
  }
  const mouseDownListeners = new Set()
  let injectedCss = ''
  const document = {
    head: { appendChild(style) { styleAppends += 1; injectedCss = style.textContent } },
    createElement: () => ({ dataset: {}, remove() { styleRemoves += 1 } }),
    activeElement: null,
    addEventListener(type, fn, capture) { if (type === 'mousedown' && capture === true) mouseDownListeners.add(fn) },
    removeEventListener(type, fn, capture) { if (type === 'mousedown' && capture === true) mouseDownListeners.delete(fn) },
  }
  const sandbox = { window: { __ModuleLoader__: { load(value) { definition = value } } }, document, console, Symbol, Object, Array, String, Number, Boolean, JSON, structuredClone, Set, Map, Error,
    fetch: async (url, init) => {
      fetchCalls.push({ url: String(url), method: init === undefined || init === null ? 'GET' : String(init.method || 'GET'), body: init === undefined || init === null || typeof init.body !== 'string' ? undefined : JSON.parse(init.body) })
      throw new Error('unexpected-fetch: ' + String(url))
    },
  }
  const clientSourceText = typeof options.clientSourceText === 'string' ? options.clientSourceText : clientText
  runInNewContext(clientSourceText, sandbox)
  const moduleExports = definition.factory((name) => { if (name === 'react') return fakeReact; throw new Error('unexpected require ' + name) })

  function notify(nextSnapshot = controllerState.snapshot) {
    controllerState.snapshot = structuredClone(nextSnapshot)
    notificationCount += 1
    for (const listener of [...listeners]) listener()
  }
  const formController = {
    getSnapshot: () => controllerState.snapshot,
    subscribe: (listener) => {
      subscribeCount += 1
      listeners.add(listener)
      let active = true
      return () => { if (active) { active = false; if (listeners.delete(listener)) unsubscribeCount += 1 } }
    },
    mutate: async (ops, revision) => {
      calls.push({ ops: structuredClone(ops), revision })
      if (revision !== controllerState.snapshot.revision) {
        if (options.recoveryFailure === true) { recoveryReadAttempts += 1; throw new Error('snapshot restore read failed') }
        notify(controllerState.snapshot)
        return false
      }
      if (outcome === 'throw') throw new Error('mutate failed')
      const accepted = typeof outcome === 'function' ? await outcome() : outcome
      if (accepted === true) {
        const { value, revision: currentRevision } = controllerState.snapshot
        notify({ ...controllerState.snapshot, revision: currentRevision + 1, value: { ...value, ...opValues({ ops }) } })
      }
      return accepted
    },
  }
  const surfaceContext = {
    get: (key) => key === 'remote:models' && typeof options.modelCatalog === 'function' ? {
      catalog: () => { modelCatalogCalls += 1; return options.modelCatalog() },
    } : undefined,
    locale: {
      bind: () => (key) => key,
      register: (namespace, dictionaries) => { localeRegisters.push({ namespace, dictionaries: structuredClone(dictionaries) }); return () => {} },
    },
    configForms: {
      get: (namespace) => { configFormGets.push(namespace); return formController },
      whileServed: (names, callback) => { configFormServes.push([...names]); return callback() },
    },
    slots: {
      inject: (name, callback) => {
        slotInjectCalls.push(name)
        const record = { name, callback, active: true, cleanup: undefined }
        const off = () => {
          if (!record.active) return
          record.active = false
          if (typeof record.cleanup === 'function') record.cleanup()
        }
        record.off = off
        injectionRecords[name] = record
        injectionDisposers[name] = off
        try {
          record.cleanup = callback()
        } catch (error) {
          record.error = error
          record.active = false
          if (name === 'plugins.bundle.config') surfaceContext.bundleConfigRegisterError = error
          throw error
        }
        return off
      },
      register: (registerOptions, component) => {
        slotRegisterCalls.push({ ...registerOptions })
        if (failBundleConfig && registerOptions.name === 'plugins.bundle.config' && registerOptions.key === 'dsh-extra-plan') throw new Error('bundle config register failed')
        const entry = { options: registerOptions, component }
        registrations.push(entry)
        registerCalls[registerOptions.name] = (registerCalls[registerOptions.name] || 0) + 1
        let disposed = false
        return () => {
          if (disposed) return
          disposed = true
          registrationDisposals += 1
          registerDisposeCounts[registerOptions.name] = (registerDisposeCounts[registerOptions.name] || 0) + 1
          const index = registrations.indexOf(entry)
          if (index >= 0) registrations.splice(index, 1)
        }
      },
    },
    effect: (fn, label) => {
      const record = { fn, label, active: true, cleanup: undefined }
      const runEffect = () => {
        if (!record.active) return
        if (typeof record.cleanup === 'function') { record.cleanup(); record.cleanup = undefined }
        record.cleanup = fn()
      }
      record.rerun = runEffect
      runEffect()
      const cleanup = () => {
        if (!record.active) return
        record.active = false
        if (typeof record.cleanup === 'function') { record.cleanup(); record.cleanup = undefined }
      }
      record.dispose = cleanup
      cleanups.push(cleanup)
      if (label === 'dsh-extra-plan-settings: same-page config surfaces') surfaceEffectRecord = record
      return cleanup
    },
  }
  moduleExports.apply(surfaceContext)

  function find(node, predicate) {
    if (node === null || node === undefined) return undefined
    if (predicate(node)) return node
    for (const child of node.children || []) {
      const found = find(child, predicate)
      if (found !== undefined) return found
    }
    return undefined
  }
  function renderModelControls(node) {
    if (Array.isArray(node)) return node.map(renderModelControls)
    if (node === null || typeof node !== 'object') return node
    if (typeof node.type === 'function' && ['model-select', 'reasoning-effort'].includes(node.props.field?.control)) {
      const key = node.props.field.key
      if (!modelRunners.has(key)) modelRunners.set(key, createRunner(key))
      const rendered = modelRunners.get(key).render(node.type, node.props)
      return typeof rendered?.type === 'function' ? renderModelControls(rendered) : rendered
    }
    return { ...node, children: node.children.map(renderModelControls) }
  }
  function unmountPanel() {
    panelRunner?.unmount()
    panelRunner = undefined
    panelKey = undefined
    for (const runner of modelRunners.values()) runner.unmount()
    modelRunners.clear()
  }
  function formViewFromTree(formTree, entry) {
    const panel = find(formTree, (node) => node?.props?.role === 'tabpanel')
    const element = panel.children[0]
    if (panelKey !== element.props.key) {
      unmountPanel()
      panelKey = element.props.key
      panelRunner = createRunner('panel')
    }
    const tree = renderModelControls(panelRunner.render(element.type, element.props))
    const tabs = find(formTree, (node) => node?.props?.role === 'tablist').children.flat()
    const buttons = walkTree(tree).filter((node) => node?.props?.className === 'esp-btn esp-btnPrimary')
    return { entry, button: buttons[0], buttons, panel, tabs, tree }
  }
  function detailChrome() {
    const entry = registrations.find((item) => item.options.name === 'plugins.bundle.config' && item.options.key === 'dsh-extra-plan')
    if (entry === undefined) return undefined
    const section = detailRunner.render(entry.component, { view: 'page' })
    return { entry, settingsCard: section.type(section.props) }
  }
  function renderDetailOnce() {
    const chrome = detailChrome()
    if (chrome === undefined) return undefined
    const { entry, settingsCard } = chrome
    const formCandidates = (settingsCard.children || []).filter((child) => child !== null && child !== undefined && typeof child.type === 'function' && child.props !== null && child.props !== undefined && Object.prototype.hasOwnProperty.call(child.props, 'configForm'))
    if (formCandidates.length !== 1) return undefined
    const formElement = formCandidates[0]
    const formTree = detailFormRunner.render(formElement.type, formElement.props)
    return formViewFromTree(formTree, entry)
  }
  function renderDetail(config = {}) {
    let view
    let rounds = 0
    do {
      view = renderDetailOnce()
      rounds += 1
      if (config.flush === false || (!detailRunner.dirty && !detailFormRunner.dirty && !panelRunner?.dirty && ![...modelRunners.values()].some((runner) => runner.dirty)) || rounds >= 12) break
    } while (true)
    return view
  }
  function rebuildSurfaces() {
    if (surfaceEffectRecord === undefined) throw new Error('surface effect not captured')
    surfaceEffectRecord.rerun()
  }
  function unmount() {
    for (const cleanup of cleanups) cleanup()
    detailRunner.unmount()
    detailFormRunner.unmount()
    unmountPanel()
  }
  const result = { calls, fetchCalls, localeRegisters, configFormGets, configFormServes, slotInjectCalls, slotRegisterCalls, states, registrations, injectionDisposers, cleanups, context: surfaceContext, renderDetail, detailChrome, notify, rebuildSurfaces, unmount, renderStats, formController }
  Object.defineProperty(result, 'modelCatalogCalls', { get: () => modelCatalogCalls })
  Object.defineProperty(result, 'mouseDownListenerCount', { get: () => mouseDownListeners.size })
  result.focusNode = (node) => { document.activeElement = node }
  result.focusedNode = () => document.activeElement
  result.mouseDown = (target, button = 0) => {
    for (const fn of [...mouseDownListeners]) fn({ target, button })
  }
  Object.defineProperty(result, 'registrationDisposals', { get: () => registrationDisposals })
  Object.defineProperty(result, 'registerCalls', { get: () => ({ ...registerCalls }) })
  Object.defineProperty(result, 'registerDisposeCounts', { get: () => ({ ...registerDisposeCounts }) })
  Object.defineProperty(result, 'styleAppends', { get: () => styleAppends })
  Object.defineProperty(result, 'injectedCss', { get: () => injectedCss })
  Object.defineProperty(result, 'styleRemoves', { get: () => styleRemoves })
  Object.defineProperty(result, 'subscribeCount', { get: () => subscribeCount })
  Object.defineProperty(result, 'unsubscribeCount', { get: () => unsubscribeCount })
  Object.defineProperty(result, 'activeListeners', { get: () => listeners.size })
  Object.defineProperty(result, 'notificationCount', { get: () => notificationCount })
  Object.defineProperty(result, 'recoveryReadAttempts', { get: () => recoveryReadAttempts })
  return result
}
const values = { anchoredBootstrap: true, creativeMode: false, toolPresentationMode: 'native', runcodeCatchGate: false, crossProviderPlannerModel: false, plannerModel: 'm', plannerPromptSuffix: 's', exploreBudget: 18, modelProbeTimeoutSeconds: 3, otherAgentModel: '', plannerReasoningEffort: '', otherAgentReasoningEffort: '', reviewerUsesPlannerModel: false }
function walkTree(node, output = []) {
  if (node === null || node === undefined) return output
  if (Array.isArray(node)) { for (const child of node) walkTree(child, output); return output }
  output.push(node)
  for (const child of node.children || []) walkTree(child, output)
  return output
}
function fieldRowsOf(view) {
  const tree = walkTree(view?.tree)
  return tree.filter((node) => node !== null && node !== undefined && node.props?.className === 'esp-field' && Array.isArray(node.children) && node.children.length >= 2).map((label) => {
    const key = label.children[0]?.children?.[0]?.children?.[0]
    const rowHint = tree.find((node) => typeof node?.props?.className === 'string' && node.props.className.includes('esp-rowHint') && node.props['data-hint-for'] === key)?.children?.[0]
    return { key, control: label.children[1], hint: label.children[2]?.children?.[0] ?? rowHint }
  })
}
const UI_FIELD_ORDER = {
  generalSection: ['anchoredBootstrap', 'creativeMode', 'toolPresentationMode', 'runcodeCatchGate'],
  proSection: ['crossProviderPlannerModel', 'plannerModel', 'plannerReasoningEffort', 'plannerPromptSuffix', 'exploreBudget', 'otherAgentModel', 'otherAgentReasoningEffort', 'reviewerUsesPlannerModel', 'modelProbeTimeoutSeconds'],
}
// 只调整可见顺序；批量提交仍使用原字段顺序。
const SETTINGS_OP_ORDER = {
  generalSection: UI_FIELD_ORDER.generalSection,
  proSection: ['crossProviderPlannerModel', 'plannerModel', 'plannerPromptSuffix', 'exploreBudget', 'modelProbeTimeoutSeconds', 'otherAgentModel', 'plannerReasoningEffort', 'otherAgentReasoningEffort', 'reviewerUsesPlannerModel'],
}
function showTab(harness, label) {
  const view = harness.renderDetail()
  const tab = view.tabs.find((item) => item.children[0] === label)
  if (!tab.props['aria-selected']) tab.props.onClick()
  return harness.renderDetail()
}
function changeControl(harness, key, value) {
  rowOf(harness, key).control.props.onChange({ target: { value: String(value) } })
}
async function saveEdit(harness, key, value) {
  changeControl(harness, key, value)
  await harness.renderDetail().button.props.onClick()
}
// 六个 pro/通用开关的 descriptor hint 统一写「新会话/新子代理生效」；HINT_SCOPE_SUFFIXES 保留以兼容既有 descriptor。
const HINT_SCOPE_SUFFIXES = ['立即生效', '重启生效', '新会话/新子代理生效', '新子代理生效']
const RESTART_SCOPE_KEYS = ['toolPresentationMode']
function hintScopeOf(hint) {
  if (typeof hint !== 'string') return ''
  return HINT_SCOPE_SUFFIXES.find((suffix) => hint.endsWith(suffix)) || ''
}
const MODEL_KEYS = new Set(['plannerModel', 'otherAgentModel'])
const EFFORT_KEYS = new Set(['plannerReasoningEffort', 'otherAgentReasoningEffort'])
const rowOf = (harness, key) => fieldRowsOf(harness.renderDetail()).find((row) => row.key === key)
const modelTrigger = (row) => walkTree(row?.control).find((node) => node?.props?.['aria-haspopup'] === 'listbox')
const modelInput = (row) => walkTree(row?.control).find((node) => node?.props?.role === 'combobox')
function observeModelBlur(row, harness) {
  let count = 0
  const view = row()
  const inside = {}
  const outside = {}
  const next = {}
  const previous = {}
  const save = {}
  const saveChild = {}
  const boundary = { contains: (target) => target === input || target === inside }
  const blur = (relatedTarget = null) => {
    count += 1
    harness.focusNode(relatedTarget)
    row().control.props.onBlur({ currentTarget: boundary, relatedTarget })
  }
  const input = { blur, focus: () => harness.focusNode(input) }
  modelInput(view).props.ref.current = input
  if (view.control.props.ref) view.control.props.ref.current = boundary
  function mouseDown(target, relatedTarget = target) {
    harness.mouseDown(target)
    if (boundary.contains(target)) return
    if (harness.focusedNode() === input) blur(relatedTarget)
    else harness.focusNode(relatedTarget)
  }
  function tab(shiftKey = false) {
    const event = keyEvent('Tab', shiftKey)
    modelInput(row()).props.onKeyDown(event)
    if (!event.defaultPrevented && harness.focusedNode() === input) blur(shiftKey ? previous : next)
    return event
  }
  return { blur, focus: input.focus, mouseDown, tab, inside, outside, next, previous, save, saveChild, get count() { return count } }
}
const modelOptions = (row) => walkTree(row?.control).filter((node) => node?.props?.role === 'option')
const modelLabels = (row) => modelOptions(row).map((node) => node.children[0])
const keyEvent = (key, shiftKey = false) => ({
  key, shiftKey, defaultPrevented: false, propagationStopped: false,
  preventDefault() { this.defaultPrevented = true },
  stopPropagation() { this.propagationStopped = true },
})
const remoteOk = (value) => ({ ok: true, value })
const CATALOG_EFFORTS = [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }]
const catalog = (...groups) => ({ groups: groups.map((models) => ({ models: models.map((id) => ({ id, name: 'display-' + id, reasoning: { efforts: CATALOG_EFFORTS } })) })), failures: [] })
function uiFieldContractOk(rows, label) {
  if (!isDeepStrictEqual(rows.map((row) => row.key), UI_FIELD_ORDER[label])) return false
  const booleanKeys = new Set(['anchoredBootstrap', 'creativeMode', 'runcodeCatchGate', 'crossProviderPlannerModel', 'reviewerUsesPlannerModel'])
  const restartScopeKeys = []
  for (const row of rows) {
    const hintScope = hintScopeOf(row.hint)
    if (!EFFORT_KEYS.has(row.key) && hintScope === '') return false
    if (hintScope === '重启生效') restartScopeKeys.push(row.key)
    const optionValues = (row.control?.children || []).flatMap((child) => Array.isArray(child) ? child : [child]).map((option) => option?.props?.value)
    if (booleanKeys.has(row.key)) {
      if (row.control?.type !== 'select' || JSON.stringify(optionValues) !== JSON.stringify(['true', 'false'])) return false
    } else if (row.key === 'toolPresentationMode') {
      if (row.control?.type !== 'select' || JSON.stringify(optionValues) !== JSON.stringify(['native', 'ptc'])) return false
    } else if (MODEL_KEYS.has(row.key)) {
      const trigger = modelTrigger(row)
      if (trigger?.type !== 'button' || trigger.props['aria-expanded'] !== false || modelInput(row)?.type !== 'input' || walkTree(row.control).filter((node) => node?.type === 'input').length !== 1) return false
    } else if (EFFORT_KEYS.has(row.key)) {
      const trigger = modelTrigger(row)
      if (trigger?.type !== 'button' || trigger.props['aria-expanded'] !== false || modelInput(row)?.type !== 'input' || modelInput(row)?.props?.readOnly === true || walkTree(row.control).filter((node) => node?.type === 'input').length !== 1) return false
    } else if (row.key === 'plannerPromptSuffix') {
      if (row.control?.type !== 'textarea') return false
    } else if (row.key === 'exploreBudget' || row.key === 'modelProbeTimeoutSeconds') {
      if (row.control?.props?.max !== (row.key === 'modelProbeTimeoutSeconds' ? '30' : undefined)) return false
      if (row.control?.type !== 'input' || row.control.props?.type !== 'number' || row.control.props?.min !== '1' || row.control.props?.step !== '1') return false
    } else if (row.control?.type !== 'input' || row.control.props?.type !== 'text') return false
  }
  return isDeepStrictEqual(restartScopeKeys, label === 'generalSection' ? RESTART_SCOPE_KEYS : [])
}
async function exerciseInteractiveControls(snapshot, label, options = {}) {
  const target = options.target === undefined ? { anchoredBootstrap: false, creativeMode: true, toolPresentationMode: 'ptc', runcodeCatchGate: true, crossProviderPlannerModel: true, plannerModel: 'interactive-model', plannerPromptSuffix: 'changed\n"suffix\\path', exploreBudget: 27, modelProbeTimeoutSeconds: 7, otherAgentModel: 'child-model', plannerReasoningEffort: 'high', otherAgentReasoningEffort: 'low', reviewerUsesPlannerModel: true } : options.target
  const harness = makeClientHarness(snapshot, true, false, false, { ...options, modelCatalog: () => remoteOk(catalog(['interactive-model', 'child-model'])) })
  const rows = fieldRowsOf(showTab(harness, label))
  for (const row of rows) {
    if (!Object.prototype.hasOwnProperty.call(target, row.key)) continue
    if (MODEL_KEYS.has(row.key)) {
      await modelTrigger(rowOf(harness, row.key)).props.onClick()
      const label = target[row.key] === '' ? 'modelDefault' : target[row.key]
      modelOptions(rowOf(harness, row.key)).find((option) => option.children[0] === label).props.onClick()
    } else if (EFFORT_KEYS.has(row.key)) {
      await modelTrigger(rowOf(harness, row.key)).props.onClick()
      const label = target[row.key] === '' ? 'effortDefault' : String(target[row.key]).toLowerCase()
      modelOptions(rowOf(harness, row.key)).find((option) => option.children[0] === label).props.onClick()
    } else row.control.props.onChange({ target: { value: String(target[row.key]) } })
  }
  const changedView = harness.renderDetail()
  const button = changedView?.button
  if (button !== undefined) await button.props.onClick()
  const call = harness.calls[0]
  return { harness, rows, target: Object.fromEntries(UI_FIELD_ORDER[label].map((key) => [key, target[key]])), call }
}
async function exerciseClient(snapshot, outcome, expectedKind, label, savingInitial = false) {
  const harness = makeClientHarness(snapshot, outcome, false, savingInitial)
  const view = harness.renderDetail()
  if (view === undefined || view.button === undefined) { check(label + ' 渲染保存按钮', false); return harness }
  await saveEdit(harness, 'creativeMode', true)
  const gotKind = messageKind(harness)
  check(label + ' 提示状态正确', gotKind === expectedKind)
  return harness
}
const readySnapshot = { status: 'ready', writable: true, revision: 42, value: values }
const interactive = await exerciseInteractiveControls(readySnapshot, 'generalSection')
const interactivePro = await exerciseInteractiveControls(readySnapshot, 'proSection')
{
  const h = makeClientHarness(readySnapshot)
  showTab(h, 'proSection')
  for (const bad of ['', 0, 31, 1.5]) {
    await saveEdit(h, 'modelProbeTimeoutSeconds', bad)
    check('超时时长拒绝非法草稿 ' + JSON.stringify(bad), h.calls.length === 0 && messageKind(h) === 'error')
  }
  await saveEdit(h, 'modelProbeTimeoutSeconds', 7)
  check('超时时长只提交一个数值叶', h.calls.length === 1 && h.calls[0].revision === 42 && isDeepStrictEqual(h.calls[0].ops, [{ op: 'set', path: ['modelProbeTimeoutSeconds'], value: 7 }]))
  h.unmount()
}
const settingRules = [...interactive.harness.injectedCss.matchAll(/([^{}]+)\{([^{}]+)\}/g)]
const declarationsFor = (selector) => settingRules.filter((rule) => rule[1].split(',').map((part) => part.trim()).includes(selector)).map((rule) => rule[2])
check('原生下拉焦点有且只有旧的品牌色边框与外描边', isDeepStrictEqual(declarationsFor('.esp-select:focus-visible'), ['border-color:var(--dsw-alias-brand-primary);outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px']))
check('输入框和文本域焦点保留有且仅有一道内描边声明', ['.esp-input', '.esp-textarea'].every((selector) => isDeepStrictEqual(declarationsFor(selector + ':focus-visible'), ['border-color:transparent;outline:2px solid var(--dsw-alias-brand-primary,Highlight);outline-offset:-2px'])))
check('三个控件类的未聚焦边框保持原令牌与宽度', ['.esp-input', '.esp-textarea', '.esp-select'].every((selector) => {
  const [decl, ...extra] = declarationsFor(selector)
  return extra.length === 0 && decl?.split(';').includes('border:.5px solid var(--dsw-alias-border-l4)')
}))
for (const [label, exercise] of [['generalSection', interactive], ['proSection', interactivePro]]) {
  check('V05 ' + label + ' 字段顺序、控件类型、选项、min/step 与 hint', uiFieldContractOk(fieldRowsOf(exercise.harness.renderDetail()), label))
  check('V05 ' + label + ' 一次提交本页变更与正确类型', exercise.harness.calls.length === 1 && exercise.call.revision === 42 && isDeepStrictEqual(exercise.call.ops.map((op) => op.path[0]), SETTINGS_OP_ORDER[label]) && isDeepStrictEqual(opValues(exercise.call), exercise.target))
}

const tabsHarness = makeClientHarness(readySnapshot)
const homeTab = tabsHarness.renderDetail()
check('默认通用，Tab 与面板关联、当前页一个保存', homeTab.tabs.length === 2 && homeTab.tabs.map((tab) => tab.children[0]).join(',') === 'generalSection,proSection' && homeTab.tabs.map((tab) => tab.props['aria-selected']).join(',') === 'true,false' && homeTab.tabs[0].props['aria-controls'] === homeTab.panel.props.id && homeTab.tabs[0].props.id === homeTab.panel.props['aria-labelledby'] && homeTab.tabs[1].props['aria-controls'] === undefined && homeTab.buttons.length === 1 && rowOf(tabsHarness, 'plannerModel') === undefined)
await homeTab.button.props.onClick()
changeControl(tabsHarness, 'creativeMode', true)
const tabArrow = keyEvent('ArrowRight')
homeTab.tabs[0].props.onKeyDown(tabArrow)
const firstPro = tabsHarness.renderDetail()
check('键盘切到子代理，放弃通用草稿且不保存', tabArrow.defaultPrevented && firstPro.tabs[1].props['aria-selected'] === true && firstPro.tabs[1].props['aria-controls'] === firstPro.panel.props.id && firstPro.tabs[0].props['aria-controls'] === undefined && firstPro.buttons.length === 1 && rowOf(tabsHarness, 'creativeMode') === undefined && tabsHarness.calls.length === 0)
changeControl(tabsHarness, 'plannerPromptSuffix', '丢弃的子代理草稿')
showTab(tabsHarness, 'generalSection')
check('切回通用读已保存值，两个方向切换都没有写入', rowOf(tabsHarness, 'creativeMode').control.props.value === 'false' && tabsHarness.calls.length === 0)
showTab(tabsHarness, 'proSection')
check('切回子代理没有保留旧草稿', rowOf(tabsHarness, 'plannerPromptSuffix').control.props.value === values.plannerPromptSuffix)
showTab(tabsHarness, 'generalSection')
changeControl(tabsHarness, 'creativeMode', true)
changeControl(tabsHarness, 'creativeMode', false)
await tabsHarness.renderDetail().button.props.onClick()
check('控件改回原值保存不写', tabsHarness.calls.length === 0)
tabsHarness.notify({ ...readySnapshot, revision: 43, value: { ...values, plannerPromptSuffix: '外部保存' } })
showTab(tabsHarness, 'proSection')
check('进入目标页读宿主已同步的最新配置', rowOf(tabsHarness, 'plannerPromptSuffix').control.props.value === '外部保存')
await saveEdit(tabsHarness, 'exploreBudget', 26)
showTab(tabsHarness, 'generalSection')
await saveEdit(tabsHarness, 'creativeMode', true)
const storedAfterBoth = tabsHarness.formController.getSnapshot()
check('两页各仅提交一项且保留他页持久值', isDeepStrictEqual(tabsHarness.calls, [
  { revision: 43, ops: [{ op: 'set', path: ['exploreBudget'], value: 26 }] },
  { revision: 44, ops: [{ op: 'set', path: ['creativeMode'], value: true }] },
]) && isDeepStrictEqual(storedAfterBoth.value, { ...values, plannerPromptSuffix: '外部保存', exploreBudget: 26, creativeMode: true }) && tabsHarness.fetchCalls.length === 0)
showTab(tabsHarness, 'proSection')
check('换页不带旧页成功消息并重读已保存值', messageText(tabsHarness) === '' && rowOf(tabsHarness, 'exploreBudget').control.props.value === '26')
tabsHarness.unmount()

let finishSave
const pendingHarness = makeClientHarness(readySnapshot, () => new Promise((resolve) => { finishSave = resolve }))
changeControl(pendingHarness, 'creativeMode', true)
const beforeSave = pendingHarness.renderDetail()
const pendingSave = beforeSave.button.props.onClick()
await beforeSave.button.props.onClick()
beforeSave.tabs[1].props.onClick()
const busyView = pendingHarness.renderDetail()
check('写入排队时同一旧回调不重提，且不会切到另一页', pendingHarness.calls.length === 1 && busyView.button.props.disabled && busyView.tabs.every((tab) => tab.props.disabled) && busyView.tabs[0].props['aria-selected'])
finishSave(true)
await pendingSave
const afterSave = showTab(pendingHarness, 'proSection')
check('写入完成后可以切页且不继承上一页的状态', afterSave.tabs[1].props['aria-selected'] && !afterSave.button.props.disabled && messageText(pendingHarness) === '')
pendingHarness.unmount()

const remoteCatalogContract = makeClientHarness(readySnapshot, true, false, false, {
  modelCatalog: () => ({ ok: true, value: catalog(['rc5-model']) }),
})
showTab(remoteCatalogContract, 'proSection')
await modelTrigger(rowOf(remoteCatalogContract, 'plannerModel')).props.onClick()
check('RemoteResult 回包成功时列出目录模型而非误报不可用', isDeepStrictEqual(modelLabels(rowOf(remoteCatalogContract, 'plannerModel')), ['modelDefault', 'rc5-model']))

const partial = { ...catalog(['z', 'a', ''], ['a', 'b']), failures: [{ id: 'bad' }] }
const directoryReplies = [remoteOk(partial), remoteOk(catalog(['new-model', 'b'])), remoteOk(catalog(['child-model'])), remoteOk(catalog())]
const directories = makeClientHarness(readySnapshot, true, false, false, { modelCatalog: () => directoryReplies.shift() })
showTab(directories, 'proSection')
const plannerRow = () => rowOf(directories, 'plannerModel')
const otherRow = () => rowOf(directories, 'otherAgentModel')
const valueOf = (row) => modelInput(row).props.value
const statusOf = (row) => walkTree(row.control).find((node) => node?.props?.role === 'status')?.children[0]
const inputText = (row, value) => modelInput(row).props.onChange({ target: { value } })
check('进页不请求目录，模型下拉未展开不额外查询且保留已存 ID', valueOf(plannerRow()) === 'm' && directories.modelCatalogCalls === 0)
await modelTrigger(plannerRow()).props.onClick()
check('部分 provider 失败仍显示去重排序的 ID，不改原值', isDeepStrictEqual(modelLabels(plannerRow()), ['modelDefault', 'a', 'b', 'z']) && valueOf(plannerRow()) === 'm' && statusOf(plannerRow()) === undefined)
modelInput(plannerRow()).props.onKeyDown(keyEvent('Escape'))
await modelInput(plannerRow()).props.onKeyDown(keyEvent('ArrowDown'))
check('键盘重开重新查询并显示新增 ID', isDeepStrictEqual(modelLabels(plannerRow()), ['modelDefault', 'b', 'new-model']) && directories.modelCatalogCalls === 2)
await inputText(plannerRow(), 'NEW-MODEL')
check('输入按 ID 忽略大小写筛选，读取不回写手填内容', isDeepStrictEqual(modelLabels(plannerRow()), ['modelDefault', 'new-model']) && valueOf(plannerRow()) === 'NEW-MODEL' && directories.modelCatalogCalls === 2)
await inputText(plannerRow(), 'display-new-model')
check('不匹配模型 name；无候选保留手填值', isDeepStrictEqual(modelLabels(plannerRow()), ['modelDefault']) && valueOf(plannerRow()) === 'display-new-model')
await inputText(plannerRow(), 'NEW-MODEL')
modelInput(plannerRow()).props.onKeyDown(keyEvent('ArrowDown'))
modelInput(plannerRow()).props.onKeyDown(keyEvent('ArrowDown'))
modelInput(plannerRow()).props.onKeyDown({ ...keyEvent('Enter'), nativeEvent: { isComposing: true } })
check('输入法合成中的 Enter 不选择、不保存', valueOf(plannerRow()) === 'NEW-MODEL' && modelInput(plannerRow()).props['aria-expanded'] === true && directories.calls.length === 0)
modelOptions(plannerRow())[1].props.onClick()
await modelTrigger(otherRow()).props.onClick()
check('其他子代理下拉独立刷新，打开与选中不调用保存', directories.modelCatalogCalls === 3 && isDeepStrictEqual(modelLabels(otherRow()), ['modelDefault', 'child-model']) && directories.calls.length === 0)
modelOptions(otherRow())[1].props.onClick()
await directories.renderDetail().button.props.onClick()
check('选具体模型后只经原保存提交准确 ID', directories.calls.length === 1 && opValues(directories.calls[0]).plannerModel === 'new-model' && opValues(directories.calls[0]).otherAgentModel === 'child-model')
await modelTrigger(otherRow()).props.onClick()
check('成功空目录只显示默认，不报不可用', isDeepStrictEqual(modelLabels(otherRow()), ['modelDefault']) && statusOf(otherRow()) === undefined)

for (const [label, modelCatalog] of [
  ['接口缺失', undefined],
  ['异步拒绝', async () => { throw new Error('offline') }],
  ['Remote 失败', () => ({ ok: false, error: { code: 'offline', message: 'offline' } })],
  ['全部提供商失败', () => remoteOk({ groups: [], failures: [{ id: 'p' }] })],
  ['形状错误', () => remoteOk({ groups: false })],
  ['非官方裸回包', () => catalog(['bare'])],
]) {
  const failedDirectory = makeClientHarness(readySnapshot, true, false, false, { modelCatalog })
  showTab(failedDirectory, 'proSection')
  const row = () => rowOf(failedDirectory, 'plannerModel')
  await modelTrigger(row()).props.onClick()
  check(label + '：目录不可用保留原值和默认选项', valueOf(row()) === 'm' && isDeepStrictEqual(modelLabels(row()), ['modelDefault']) && statusOf(row()) === 'modelCatalogUnavailable' && failedDirectory.calls.length === 0)
  await inputText(row(), 'GPT-6.2-SOL')
  modelInput(row()).props.onKeyDown(keyEvent('Enter'))
  check(label + '：按回车确认手填不自动保存', valueOf(row()) === 'GPT-6.2-SOL' && failedDirectory.calls.length === 0)
  await failedDirectory.renderDetail().button.props.onClick()
  check(label + '：回车确认后手填保存原样', failedDirectory.calls.length === 1 && failedDirectory.calls[0].ops.length === 1 && failedDirectory.calls[0].revision === 42 && opValues(failedDirectory.calls[0]).plannerModel === 'GPT-6.2-SOL')
  await modelTrigger(row()).props.onClick()
  modelOptions(row())[0].props.onClick()
  await failedDirectory.renderDetail().button.props.onClick()
  check(label + '：可显式选默认并保存空串', failedDirectory.calls.length === 2 && opValues(failedDirectory.calls[1]).plannerModel === '')
}

const unlisted = makeClientHarness(readySnapshot, true, false, false, { modelCatalog: () => remoteOk(catalog(['known'])) })
showTab(unlisted, 'proSection')
const unlistedRow = () => rowOf(unlisted, 'otherAgentModel')
await inputText(unlistedRow(), 'Custom/ID')
check('正常目录无匹配时仍可手填自定义 ID', isDeepStrictEqual(modelLabels(unlistedRow()), ['modelDefault']) && valueOf(unlistedRow()) === 'Custom/ID')
modelInput(unlistedRow()).props.onKeyDown(keyEvent('Enter'))
check('无匹配时按回车保留自定义 ID 但不自动保存', valueOf(unlistedRow()) === 'Custom/ID' && unlisted.calls.length === 0)
await unlisted.renderDetail().button.props.onClick()
check('无匹配时回车确认的自定义 ID 仍可原样保存', unlisted.calls.length === 1 && opValues(unlisted.calls[0]).otherAgentModel === 'Custom/ID')

for (const key of MODEL_KEYS) {
  const replies = []
  const h = makeClientHarness(readySnapshot, true, false, false, { modelCatalog: () => new Promise((resolve) => replies.push(resolve)) })
  showTab(h, 'proSection')
  const row = () => rowOf(h, key)
  const initial = valueOf(row())
  const focus = observeModelBlur(row, h)
  const inputClick = modelInput(row()).props.onClick
  check(key + ' 文本输入区有展开点击事件', typeof inputClick === 'function')
  if (typeof inputClick !== 'function') continue
  const opening = inputClick()
  inputClick() // 同一份未重绘的 DOM handler，不只是依赖 React 状态刷新
  await modelInput(row()).props.onClick()
  check(key + ' 首次文本点击打开，原 handler 和加载期连点都不重查', h.modelCatalogCalls === 1 && statusOf(row()) === 'loading' && valueOf(row()) === initial)
  replies[0](remoteOk(catalog(['gpt-6.2-sol', 'z-other'])))
  await opening
  check(key + ' 点文本框不按当前保存值预筛，显示完整目录', isDeepStrictEqual(modelLabels(row()), ['modelDefault', 'gpt-6.2-sol', 'z-other']))
  await inputText(row(), 'gpt-6.2')
  modelInput(row()).props.onKeyDown(keyEvent('ArrowDown'))
  modelInput(row()).props.onKeyDown(keyEvent('ArrowDown'))
  check(key + ' 覆盖已有活动候选的状态', modelInput(row()).props['aria-activedescendant'] === modelOptions(row())[1].props.id)
  modelInput(row()).props.onKeyDown(keyEvent('Enter'))
  check(key + ' 有活动项时 Enter 仍只失焦、收起、保留手填值且不保存', focus.count === 1 && valueOf(row()) === 'gpt-6.2' && modelInput(row()).props['aria-expanded'] === false && h.calls.length === 0)
  modelInput(row()).props.onKeyDown(keyEvent('Enter'))
  check(key + ' 下拉已关闭时 Enter 也只失焦保值', focus.count === 2 && valueOf(row()) === 'gpt-6.2' && h.modelCatalogCalls === 1)
  const pending = modelInput(row()).props.onClick()
  await inputText(row(), 'gpt-6.2')
  check(key + ' 关后再点会刷新，手填重置候选活动状态', h.modelCatalogCalls === 2 && modelInput(row()).props['aria-activedescendant'] === undefined)
  modelInput(row()).props.onKeyDown({ ...keyEvent('Enter'), nativeEvent: { isComposing: true } })
  check(key + ' 输入法 Enter 不会失焦或关掉还在加载的目录', focus.count === 2 && statusOf(row()) === 'loading' && valueOf(row()) === 'gpt-6.2')
  modelInput(row()).props.onKeyDown(keyEvent('Enter'))
  replies[1](remoteOk(catalog(['gpt-6.2-stale'])))
  await pending
  check(key + ' 无活动项时 Enter 仍保值，迟到回包不重开', focus.count === 3 && valueOf(row()) === 'gpt-6.2' && modelInput(row()).props['aria-expanded'] === false && modelLabels(row()).length === 0 && h.calls.length === 0)
  const reloaded = modelInput(row()).props.onClick()
  replies[2](remoteOk(catalog(['fresh'])))
  await reloaded
  check(key + ' 回车关闭后重开仍重新获取新目录', h.modelCatalogCalls === 3 && isDeepStrictEqual(modelLabels(row()), ['modelDefault', 'fresh']))
  focus.focus()
  await inputText(row(), 'Tab/Manual')
  const tab = focus.tab()
  check(key + ' Tab 原生跳到后一个控件，收起并保留手填、不写入', !tab.defaultPrevented && !tab.propagationStopped && focus.count === 4 && h.focusedNode() === focus.next && modelInput(row()).props['aria-expanded'] === false && valueOf(row()) === 'Tab/Manual' && h.calls.length === 0)
  await h.renderDetail().button.props.onClick()
  check(key + ' Tab 确认后显式保存可提交手填原样值', h.calls.length === 1 && opValues(h.calls[0])[key] === 'Tab/Manual')
  focus.focus()
  const reverseLoading = inputText(row(), 'ShiftTab/Manual')
  const reverseTab = focus.tab(true)
  replies[3](remoteOk(catalog(['late-after-tab'])))
  await reverseLoading
  check(key + ' Shift+Tab 原生跳到前一个控件，收起并保留手填、不写入', !reverseTab.defaultPrevented && !reverseTab.propagationStopped && focus.count === 5 && h.focusedNode() === focus.previous && modelInput(row()).props['aria-expanded'] === false && valueOf(row()) === 'ShiftTab/Manual' && h.calls.length === 1)
  await h.renderDetail().button.props.onClick()
  check(key + ' Shift+Tab 确认后显式保存可提交手填原样值', h.calls.length === 2 && opValues(h.calls[1])[key] === 'ShiftTab/Manual')
  focus.focus()
  const unconfirmed = inputText(row(), 'Cancel/Unconfirmed')
  modelInput(row()).props.onKeyDown(keyEvent('Escape'))
  replies[4](remoteOk(catalog(['late-after-escape'])))
  await unconfirmed
  check(key + ' 同页保存 B 后再次输入 C 按 Esc 恢复 B 而不是进页原值', valueOf(row()) === 'ShiftTab/Manual' && h.formController.getSnapshot().value[key] === 'ShiftTab/Manual' && h.calls.length === 2)
  await h.renderDetail().button.props.onClick()
  check(key + ' Esc 后再点保存不回写旧模型', h.calls.length === 2 && h.formController.getSnapshot().value[key] === 'ShiftTab/Manual')
}

for (const key of MODEL_KEYS) {
  const otherKey = key === 'plannerModel' ? 'otherAgentModel' : 'plannerModel'
  for (const viaMouse of [true, false]) {
    const h = makeClientHarness(readySnapshot, true, false, false, { modelCatalog: () => remoteOk(catalog(['catalog-id'])) })
    showTab(h, 'proSection')
    const row = () => rowOf(h, key)
    const otherRow = () => rowOf(h, otherKey)
    const focus = observeModelBlur(row, h)
    await inputText(otherRow(), 'Other/Confirmed')
    modelInput(otherRow()).props.onKeyDown(keyEvent('Enter'))
    fieldRowsOf(h.renderDetail()).find((row) => row.key === 'exploreBudget').control.props.onChange({ target: { value: '271' } })
    focus.focus()
    await inputText(row(), 'Save/Unconfirmed')
    const click = h.renderDetail().button.props.onClick
    if (viaMouse) focus.mouseDown(focus.saveChild, focus.save)
    await click() // use the already rendered handler, without rendering between blur and Save
    const ops = h.calls.length === 1 ? opValues(h.calls[0]) : {}
    check(key + (viaMouse ? ' 鼠标直接保存' : ' 未派发失焦的直接保存') + ' 回退当前模型且照常提交其他设置', focus.count === 1 && valueOf(row()) === values[key] && modelInput(row()).props['aria-expanded'] === false && h.calls.length === 1 && h.calls[0].ops.length === 2 && h.calls[0].revision === 42 && !Object.hasOwn(ops, key) && ops[otherKey] === 'Other/Confirmed' && ops.exploreBudget === 271)
  }
}

for (const key of MODEL_KEYS) {
  const otherKey = key === 'plannerModel' ? 'otherAgentModel' : 'plannerModel'
  const loadingSnapshot = { ...readySnapshot, status: 'loading', value: { ...values, [key]: 'loading-placeholder' } }
  const h = makeClientHarness(loadingSnapshot, true, false, false, { modelCatalog: () => remoteOk(catalog(['catalog-id'])) })
  showTab(h, 'proSection')
  check(key + ' 未 ready 时尚未渲染模型框', rowOf(h, key) === undefined)
  h.notify(readySnapshot)
  const row = () => rowOf(h, key)
  const pair = () => rowOf(h, otherKey)
  const initial = values[key]
  const focus = observeModelBlur(row, h)
  focus.focus()
  await inputText(row(), 'gpt-6.2')
  modelInput(row()).props.onKeyDown(keyEvent('Enter'))
  check(key + ' 首次 ready 后按 Enter 保留 B 且不改另一字段', valueOf(row()) === 'gpt-6.2' && valueOf(pair()) === values[otherKey] && focus.count === 1 && h.calls.length === 0)
  focus.focus()
  await inputText(row(), 'manual-C-escape')
  focus.mouseDown(focus.inside)
  check(key + ' 点控件内不取消手填', modelInput(row()).props['aria-expanded'] === true && valueOf(row()) === 'manual-C-escape' && focus.count === 1)
  await modelTrigger(row()).props.onClick()
  check(key + ' 箭头仅收起仍保留手填', modelInput(row()).props['aria-expanded'] === false && valueOf(row()) === 'manual-C-escape')
  modelInput(row()).props.onKeyDown(keyEvent('Escape'))
  check(key + ' 下拉已关闭时 Esc 也失焦并恢复进页 A', valueOf(row()) === initial && focus.count === 2 && modelInput(row()).props['aria-expanded'] === false && h.calls.length === 0)
  focus.focus()
  await inputText(row(), 'gpt-6.2')
  modelInput(row()).props.onKeyDown(keyEvent('Enter'))
  focus.focus()
  await inputText(row(), 'manual-C-mouse')
  focus.mouseDown(focus.outside, null)
  check(key + ' 鼠标点框外空白失焦并恢复进页 A 而不是 B', valueOf(row()) === initial && focus.count === 4 && modelInput(row()).props['aria-expanded'] === false && valueOf(pair()) === values[otherKey] && h.calls.length === 0)
  for (const destination of [focus.outside, null]) {
    focus.focus()
    await inputText(row(), 'Manual/Confirmed-B')
    modelInput(row()).props.onKeyDown(keyEvent('Enter'))
    focus.focus()
    await inputText(row(), 'Manual/Unconfirmed-C')
    const countBeforeBlur = focus.count
    focus.blur(destination)
    check(key + (destination === null ? ' 无 relatedTarget 的失焦' : ' 程序移焦') + ' 恢复进页 A 而不是 B', focus.count === countBeforeBlur + 1 && h.focusedNode() === destination && valueOf(row()) === initial && modelInput(row()).props['aria-expanded'] === false && valueOf(pair()) === values[otherKey] && h.calls.length === 0)
  }
  h.notify({ ...readySnapshot, revision: 43, value: { ...values, [key]: 'same-page-new', [otherKey]: 'other-updated' } })
  check(key + ' 同页快照仍按原逻辑刷新草稿', valueOf(row()) === 'same-page-new')
  focus.focus()
  await inputText(row(), 'after-refresh')
  focus.mouseDown(focus.outside)
  check(key + ' 同页刷新不改进页原值，取消只覆盖当前字段', valueOf(row()) === initial && valueOf(pair()) === 'other-updated' && h.calls.length === 0)
  focus.focus()
  await inputText(row(), 'catal')
  modelOptions(row())[1].props.onClick()
  focus.mouseDown(focus.outside)
  focus.focus()
  focus.blur(focus.outside)
  check(key + ' 点选候选后点外部或普通失焦保留精确 ID', valueOf(row()) === 'catalog-id' && h.calls.length === 0)
  await h.renderDetail().button.props.onClick()
  check(key + ' 点选候选后保存提交精确 ID', h.calls.length === 1 && opValues(h.calls[0])[key] === 'catalog-id')
  focus.focus()
  await inputText(row(), 'discard-on-unmount')
  const listenersBefore = h.mouseDownListenerCount
  h.unmount()
  h.mouseDown(focus.outside)
  check(key + ' 卸载清理鼠标监听，不更新已卸载状态', listenersBefore > 0 && h.mouseDownListenerCount === 0 && h.renderStats.postUnmountSetState === 0)

  const reopenedValue = 'fresh-page-model'
  const reopened = makeClientHarness({ ...readySnapshot, value: { ...values, [key]: reopenedValue } }, true)
  showTab(reopened, 'proSection')
  const reopenedRow = () => rowOf(reopened, key)
  const reopenedFocus = observeModelBlur(reopenedRow, reopened)
  reopenedFocus.focus()
  await inputText(reopenedRow(), 'hand-typed-after-reopen')
  modelInput(reopenedRow()).props.onKeyDown(keyEvent('Escape'))
  check(key + ' 重新进入才以新页面读取值为基准', valueOf(reopenedRow()) === reopenedValue && reopenedFocus.count === 1 && reopened.calls.length === 0)

  const empty = makeClientHarness({ ...readySnapshot, value: { ...values, [key]: '' } }, true)
  showTab(empty, 'proSection')
  const emptyRow = () => rowOf(empty, key)
  const emptyFocus = observeModelBlur(emptyRow, empty)
  emptyFocus.focus()
  await inputText(emptyRow(), 'empty-base-confirmed')
  emptyFocus.tab()
  emptyFocus.focus()
  await inputText(emptyRow(), 'empty-base-unconfirmed')
  emptyFocus.blur(null)
  check(key + ' 未确认手填普通失焦可恢复进页空串', valueOf(emptyRow()) === '' && empty.calls.length === 0)
}

const resolveReplies = []
const racing = makeClientHarness(readySnapshot, true, false, false, { modelCatalog: () => new Promise((resolve) => resolveReplies.push(resolve)) })
showTab(racing, 'proSection')
const racingRow = () => rowOf(racing, 'plannerModel')
const slow = inputText(racingRow(), 'custom/Model')
check('键入首次展开，目录还在加载也可手填', racing.modelCatalogCalls === 1 && statusOf(racingRow()) === 'loading' && valueOf(racingRow()) === 'custom/Model')
await racing.renderDetail().button.props.onClick()
check('目录挂起不阻塞保存，未确认手填退回进页值', racing.calls.length === 0 && valueOf(racingRow()) === values.plannerModel && modelInput(racingRow()).props['aria-expanded'] === false)
resolveReplies[0](remoteOk(catalog(['late-after-save'])))
await slow
check('保存取消后的迟到目录回包不重开', modelInput(racingRow()).props['aria-expanded'] === false && modelLabels(racingRow()).length === 0)
modelInput(racingRow()).props.onKeyDown(keyEvent('Escape'))
const escPending = inputText(racingRow(), 'manual/escape')
modelInput(racingRow()).props.onKeyDown(keyEvent('Escape'))
const fast = modelTrigger(racingRow()).props.onClick()
resolveReplies[2](remoteOk(catalog(['fresh'])))
await fast
resolveReplies[1](remoteOk(catalog(['stale'])))
await escPending
check('Esc 后旧回包不能覆盖新目录或已恢复的原值', racing.modelCatalogCalls === 3 && isDeepStrictEqual(modelLabels(racingRow()), ['modelDefault', 'fresh']) && valueOf(racingRow()) === values.plannerModel)
modelInput(racingRow()).props.onKeyDown(keyEvent('Escape'))
const afterUnmount = modelTrigger(racingRow()).props.onClick()
showTab(racing, 'generalSection')
resolveReplies[3](remoteOk(catalog(['late'])))
await afterUnmount
check('切出子代理，迟到目录回包不更新旧页面', racing.renderStats.postUnmountSetState === 0 && racing.mouseDownListenerCount === 0 && rowOf(racing, 'plannerModel') === undefined)
showTab(racing, 'proSection')
check('切回模型框只读已保存值，不复用上一次下拉', valueOf(racingRow()) === values.plannerModel && modelLabels(racingRow()).length === 0)
racing.unmount()


const successClient = await exerciseClient(readySnapshot, true, 'ok', 'V05 实际 lazy client 成功保存')
check('V05 成功保存恰一次本页字段 set，revision 正确', isDeepStrictEqual(successClient.calls, [{ revision: 42, ops: [{ op: 'set', path: ['creativeMode'], value: true }] }]))
await exerciseClient(readySnapshot, false, 'error', 'V05 mutate=false 不显示保存成功')
await exerciseClient(readySnapshot, 'throw', 'error', 'V05 mutate抛错不显示保存成功')
const clientPutAccepted = makeClientHarness(readySnapshot, true, false, false)
const acceptedPutView = clientPutAccepted.renderDetail()
if (acceptedPutView === undefined || acceptedPutView.button === undefined) {
  check('UI双步保存 accepted 渲染保存按钮', false)
} else {
  await saveEdit(clientPutAccepted, 'creativeMode', true)
  check('UI双步保存 accepted 恰一次同源单项 mutate、提示 saved 且不再发起任何 fetch', clientPutAccepted.calls.length === 1 && clientPutAccepted.calls[0].ops.length === 1 && messageKind(clientPutAccepted) === 'ok' && messageText(clientPutAccepted) === 'saved' && clientPutAccepted.fetchCalls.length === 0)
}
const clientPutRejected = makeClientHarness(readySnapshot, false)
const rejectedPutView = clientPutRejected.renderDetail()
if (rejectedPutView !== undefined && rejectedPutView.button !== undefined) await saveEdit(clientPutRejected, 'creativeMode', true)
check('UI双步保存 mutate 失败（false）→ 无 PUT 且提示 savedPartial', clientPutRejected.fetchCalls.length === 0 && messageKind(clientPutRejected) === 'error' && messageText(clientPutRejected) === 'savedPartial')
const clientPutThrown = makeClientHarness(readySnapshot, 'throw')
const thrownPutView = clientPutThrown.renderDetail()
if (thrownPutView !== undefined && thrownPutView.button !== undefined) await saveEdit(clientPutThrown, 'creativeMode', true)
check('UI双步保存 mutate 抛错 → 无 PUT 且提示 savedPartial', clientPutThrown.fetchCalls.length === 0 && messageKind(clientPutThrown) === 'error' && messageText(clientPutThrown) === 'savedPartial')
const readOnly = makeClientHarness({ ...readySnapshot, writable: false }, true)
const readOnlyView = showTab(readOnly, 'proSection')
const readOnlyModel = rowOf(readOnly, 'plannerModel')
await inputText(readOnlyModel, 'no-edit')
await modelTrigger(readOnlyModel).props.onClick()
check('只读时模型输入和箭头都禁用，不查目录不改值', modelInput(readOnlyModel).props.disabled && modelTrigger(readOnlyModel).props.disabled && valueOf(rowOf(readOnly, 'plannerModel')) === 'm' && readOnly.modelCatalogCalls === 0)
for (const key of ['plannerReasoningEffort', 'otherAgentReasoningEffort']) {
  const readOnlyEffort = rowOf(readOnly, key)
  const catalogCallsBefore = readOnly.modelCatalogCalls
  await modelTrigger(readOnlyEffort).props.onClick()
  check('只读时 ' + key + ' 输入与箭头都禁用，不查目录不改值', modelInput(readOnlyEffort).props.disabled === true && modelTrigger(readOnlyEffort).props.disabled === true && valueOf(rowOf(readOnly, key)) === values[key] && readOnly.modelCatalogCalls === catalogCallsBefore)
}
{
  const effortDisplayCases = [['plannerReasoningEffort', 'high', 'high'], ['otherAgentReasoningEffort', 'low', 'low']]
  const effortDisplayed = []
  const effortDraftIds = []
  for (const [key, expectedLabel, expectedId] of effortDisplayCases) {
    await modelTrigger(rowOf(interactivePro.harness, key)).props.onClick()
    const shown = modelInput(rowOf(interactivePro.harness, key)).props
    const selected = modelOptions(rowOf(interactivePro.harness, key)).filter((option) => option.props['aria-selected'] === true).map((option) => option.props.key)
    effortDisplayed.push(shown.value === expectedLabel && shown.readOnly !== true && shown.placeholder === 'effortDefault')
    effortDraftIds.push(selected.length === 1 && selected[0] === expectedId)
    shown.onKeyDown(keyEvent('Escape'))
  }
  const submittedEfforts = Object.fromEntries(interactivePro.call.ops.filter((op) => EFFORT_KEYS.has(op.path[0])).map((op) => [op.path[0], op.value]))
  const emptyEffortsShowPlaceholder = ['plannerReasoningEffort', 'otherAgentReasoningEffort'].every((key) => {
    const props = modelInput(rowOf(readOnly, key)).props
    return props.value === '' && props.placeholder === 'effortDefault'
  })
  check('推理等级选中后输入框显示 effort.id（小写），草稿与提交仍为 effort.id，空值显示占位符 effortDefault', effortDisplayed.every(Boolean) && effortDraftIds.every(Boolean) && isDeepStrictEqual(submittedEfforts, { plannerReasoningEffort: 'high', otherAgentReasoningEffort: 'low' }) && emptyEffortsShowPlaceholder)
}
{
  const start = { ...values, plannerModel: 'm', otherAgentModel: 'child-model', plannerReasoningEffort: 'low', otherAgentReasoningEffort: 'high' }
  const pairs = [['plannerModel', 'plannerReasoningEffort', 'otherAgentReasoningEffort'], ['otherAgentModel', 'otherAgentReasoningEffort', 'plannerReasoningEffort']]
  for (const [modelKey, effortKey, otherEffort] of pairs) {
    for (const scenario of ['reset', 'keyboard', 'typed', 'typed-after-arrow']) {
      const h = makeClientHarness({ ...readySnapshot, value: start }, true, false, false, { modelCatalog: () => remoteOk(catalog(['m', 'child-model', 'new-model'])) })
      showTab(h, 'proSection')
      const model = () => rowOf(h, modelKey)
      const effort = () => rowOf(h, effortKey)
      await inputText(model(), start[modelKey])
      modelInput(model()).props.onKeyDown(keyEvent('Enter'))
      await inputText(model(), 'unconfirmed')
      modelInput(model()).props.onKeyDown(keyEvent('Escape'))
      check(modelKey + ' 同值确认和取消模型输入均保留推理等级', valueOf(model()) === start[modelKey] && valueOf(effort()) === start[effortKey])
      await modelTrigger(model()).props.onClick()
      modelOptions(model()).find((option) => option.props.key === 'new-model').props.onClick()
      check(modelKey + ' 模型切换后只重置配对推理等级', valueOf(model()) === 'new-model' && valueOf(effort()) === '' && valueOf(rowOf(h, otherEffort)) === start[otherEffort])
      let expected = ''
      if (scenario === 'reset') {
        await inputText(effort(), 'unconfirmed-effort')
        modelInput(effort()).props.onKeyDown(keyEvent('Escape'))
      } else {
        await modelTrigger(effort()).props.onClick()
        if (scenario !== 'typed') {
          modelInput(effort()).props.onKeyDown(keyEvent('ArrowUp'))
          if (start[effortKey] === 'high') modelInput(effort()).props.onKeyDown(keyEvent('ArrowUp'))
        }
        if (scenario !== 'keyboard') await inputText(effort(), 'custom-effort')
        modelInput(effort()).props.onKeyDown(keyEvent('Enter'))
        expected = scenario === 'keyboard' ? (start[effortKey] === 'high' ? 'low' : 'high') : 'custom-effort'
      }
      check(effortKey + ' 草稿提交意图 ' + scenario, valueOf(effort()) === expected)
      await h.renderDetail().button.props.onClick()
      const ops = h.calls.length === 1 ? opValues(h.calls[0]) : {}
      check(effortKey + ' 保存意图 ' + scenario, ops[modelKey] === 'new-model' && ops[effortKey] === expected && !Object.hasOwn(ops, otherEffort))
      h.unmount()
    }
    for (const via of ['Escape', 'mouse', 'direct', 'explicit-default', 'explicit-option', 'explicit-typed', 'last-saved', 'empty-baseline']) {
      const baseline = { ...start }
      if (via === 'empty-baseline') { baseline[modelKey] = ''; delete baseline[effortKey] }
      const h = makeClientHarness({ ...readySnapshot, value: baseline }, true, false, false, { modelCatalog: () => remoteOk(catalog(['m', 'child-model', 'new-model', 'another-model'])) })
      try {
        showTab(h, 'proSection')
        const model = () => rowOf(h, modelKey)
        const effort = () => rowOf(h, effortKey)
        const focus = observeModelBlur(model, h)
        const choose = async (row, id) => {
          await modelTrigger(row()).props.onClick()
          modelOptions(row()).find(option => option.props.key === id).props.onClick()
        }
        await choose(model, 'new-model')
        check(modelKey + ' 撤销夹具先自动清档 ' + via, valueOf(effort()) === '' && valueOf(rowOf(h, otherEffort)) === start[otherEffort] && h.calls.length === 0)
        let expected = baseline[effortKey] ?? ''
        let expectedModel = baseline[modelKey]
        if (via === 'last-saved') {
          expected = start[effortKey] === 'low' ? 'high' : 'low'
          expectedModel = 'new-model'
          await choose(effort, expected)
          await h.renderDetail().button.props.onClick()
          check(modelKey + ' 最近基线确实保存了新的模型与档位', h.calls.length === 1 && isDeepStrictEqual(opValues(h.calls[0]), { [modelKey]: expectedModel, [effortKey]: expected }))
          await choose(model, 'another-model')
        } else if (via === 'explicit-default' || via === 'explicit-option') {
          expected = via === 'explicit-default' ? '' : start[effortKey] === 'low' ? 'high' : 'low'
          await choose(effort, expected)
        } else if (via === 'explicit-typed') {
          expected = 'typed-effort'
          await inputText(effort(), expected)
          modelInput(effort()).props.onKeyDown(keyEvent('Enter'))
        }
        const before = h.calls.length
        if (via === 'mouse' || via === 'direct' || via === 'last-saved') changeControl(h, 'exploreBudget', '271')
        focus.focus()
        await inputText(model(), 'unconfirmed-third')
        const click = h.renderDetail().button.props.onClick
        if (via === 'mouse') focus.mouseDown(focus.saveChild, focus.save)
        else if (via !== 'direct') modelInput(model()).props.onKeyDown(keyEvent('Escape'))
        await click()
        const commits = h.calls.slice(before)
        const expectedOps = via.startsWith('explicit-') ? [{ [effortKey]: expected }] : via === 'Escape' || via === 'empty-baseline' ? [] : [{ exploreBudget: 271 }]
        check(modelKey + ' 撤销配对档位与实际提交 ' + via, valueOf(model()) === expectedModel && valueOf(effort()) === expected && valueOf(rowOf(h, otherEffort)) === start[otherEffort] && isDeepStrictEqual(commits.map(opValues), expectedOps) && commits.every(call => call.revision === (via === 'last-saved' ? 43 : 42)))
      } finally { h.unmount() }
    }
  }
}
{
  const effortValues = { ...values, plannerModel: 'm', otherAgentModel: 'child-model', plannerReasoningEffort: 'low', otherAgentReasoningEffort: 'high' }
  for (const key of EFFORT_KEYS) {
    const replies = []
    const h = makeClientHarness({ ...readySnapshot, value: effortValues }, true, false, false, { modelCatalog: () => new Promise((resolve) => replies.push(resolve)) })
    showTab(h, 'proSection')
    const row = () => rowOf(h, key)
    const original = effortValues[key]
    const focus = observeModelBlur(row, h)
    check(key + ' 进页保留已存 effort.id 且可编辑', valueOf(row()) === original && modelInput(row()).props.readOnly !== true)
    const opening = modelTrigger(row()).props.onClick()
    check(key + ' 展开请求目录 loading 时保留原值与默认项', h.modelCatalogCalls === 1 && statusOf(row()) === 'loading' && valueOf(row()) === original && isDeepStrictEqual(modelLabels(row()), ['effortDefault']))
    replies[0](remoteOk(catalog(['m', 'child-model'])))
    await opening
    check(key + ' 目录就绪后显示 effort.id', isDeepStrictEqual(modelLabels(row()), ['effortDefault', 'low', 'high']) && statusOf(row()) === undefined)
    await inputText(row(), 'L')
    check(key + ' 键入筛选大小写不敏感：L 只留含 l 的 id', isDeepStrictEqual(modelLabels(row()), ['effortDefault', 'low']) && valueOf(row()) === 'L' && h.modelCatalogCalls === 1 && h.calls.length === 0)
    modelInput(row()).props.onKeyDown(keyEvent('Escape'))
    check(key + ' Esc 恢复已存 effort.id 且不保存', valueOf(row()) === original && modelInput(row()).props['aria-expanded'] === false && h.calls.length === 0)
    focus.focus()
    const typed = inputText(row(), 'H')
    replies[1](remoteOk(catalog(['m', 'child-model'])))
    await typed
    check(key + ' 失焦前按 id 大小写不敏感筛选', isDeepStrictEqual(modelLabels(row()), ['effortDefault', 'high']) && valueOf(row()) === 'H' && h.modelCatalogCalls === 2)
    focus.blur(null)
    check(key + ' 失焦恢复已存 effort.id 而非手填筛选文本', valueOf(row()) === original && modelInput(row()).props['aria-expanded'] === false && h.calls.length === 0)
    h.unmount()
  }
}
{
  const value = { ...values, plannerModel: 'fixture-effort-a', otherAgentModel: 'fixture-effort-b', plannerReasoningEffort: 'low', otherAgentReasoningEffort: 'high' }
  const pairedCatalog = { groups: [{ models: [
    { id: 'fixture-effort-a', reasoning: { efforts: [{ id: 'low', name: 'Low' }] } },
    { id: 'fixture-effort-b', reasoning: { efforts: [{ id: 'high', name: 'High' }] } },
  ] }], failures: [] }
  for (const [key, expected] of [
    ['plannerReasoningEffort', ['effortDefault', 'low']],
    ['otherAgentReasoningEffort', ['effortDefault', 'high']],
  ]) {
    const h = makeClientHarness({ ...readySnapshot, value }, true, false, false, { modelCatalog: () => remoteOk(pairedCatalog) })
    try {
      showTab(h, 'proSection')
      await modelTrigger(rowOf(h, key)).props.onClick()
      const row = rowOf(h, key)
      check('异构档位 ' + key + ' 只显示配对模型的档位且不保存', isDeepStrictEqual(modelLabels(row), expected) && statusOf(row) === undefined && h.modelCatalogCalls === 1 && h.calls.length === 0)
    } finally {
      h.unmount()
    }
  }
}
if (readOnlyView !== undefined && readOnlyView.button !== undefined) await readOnlyView.button.props.onClick()
check('V05 readonly 实际按钮禁用且不调用 mutate', readOnlyView !== undefined && readOnlyView.button.props.disabled === true && readOnly.calls.length === 0)
const unavailable = makeClientHarness({ ...readySnapshot, status: 'unavailable' }, true)
const unavailableView = unavailable.renderDetail()
check('V05 draft/status 不可用实际不渲染可提交按钮', unavailableView !== undefined && unavailableView.button === undefined && unavailable.calls.length === 0)
const saving = makeClientHarness(readySnapshot, true, false, true)
const savingView = saving.renderDetail()
if (savingView !== undefined && savingView.button !== undefined) await savingView.button.props.onClick()
check('V05 正在保存按钮禁用且 mutate为零', savingView !== undefined && savingView.button.props.disabled === true && saving.calls.length === 0)
const updatedValues = { ...values, plannerModel: 'new-model', exploreBudget: 43 }
const snapshot43 = { status: 'ready', writable: true, revision: 43, value: updatedValues }
function saveNotice(harness) {
  return walkTree(harness.renderDetail()?.tree).find((node) => ['esp-ok', 'esp-err'].includes(node?.props?.className))
}
function messageKind(harness) {
  const notice = saveNotice(harness)
  return notice?.props.className === 'esp-ok' ? 'ok' : notice === undefined ? '' : 'error'
}
function messageText(harness) {
  return saveNotice(harness)?.children[0] ?? ''
}
function opValues(call) {
  return Object.fromEntries((call === undefined ? [] : call.ops).map((op) => [op.path[0], op.value]))
}
const latestClient = makeClientHarness(readySnapshot, true)
const firstPass = latestClient.renderDetail({ flush: false })
const stable42View = showTab(latestClient, 'proSection')
latestClient.notify(snapshot43)
const stable43View = latestClient.renderDetail()
if (stable43View !== undefined && stable43View.button !== undefined) await saveEdit(latestClient, 'exploreBudget', 48)
latestClient.renderDetail()
const latestCall = latestClient.calls.at(-1)
check('V05 Q04 首次加载后订阅 rev43，显示最新值并只提交新改字段', firstPass?.button === undefined && stable42View?.button !== undefined && fieldRowsOf(stable43View).find((row) => row.key === 'exploreBudget')?.control.props.value === '43' && latestClient.subscribeCount === 1 && latestClient.notificationCount === 2 && latestClient.activeListeners === 1 && latestCall?.revision === 43 && isDeepStrictEqual(opValues(latestCall), { exploreBudget: 48 }))

const staleClient = makeClientHarness(readySnapshot, true)
const stale42View = staleClient.renderDetail()
const staleButton = stale42View.button
staleClient.notify(snapshot43)
staleClient.renderDetail()
changeControl(staleClient, 'creativeMode', true)
await staleButton.props.onClick()
staleClient.renderDetail()
const conflictKind = messageKind(staleClient)
const conflictCall = staleClient.calls[0]
check('V05 Q04 旧回调携rev42被当前rev43拒绝并恢复新快照，错误而非Saved', staleClient.calls.length === 1 && conflictCall.revision === 42 && conflictKind === 'error' && staleClient.notificationCount === 2 && staleClient.activeListeners === 1)
await saveEdit(staleClient, 'creativeMode', true)
staleClient.renderDetail()
const accepted43 = staleClient.calls.at(-1)
check('V05 Q04 版本冲突恢复后只用新 revision 写本页新增修改', staleClient.calls.length === 2 && accepted43.revision === 43 && isDeepStrictEqual(opValues(accepted43), { creativeMode: true }) && messageKind(staleClient) === 'ok')

const recoveryFailureClient = makeClientHarness(readySnapshot, true, false, false, { recoveryFailure: true })
const recoveryOldButton = recoveryFailureClient.renderDetail().button
recoveryFailureClient.notify(snapshot43)
recoveryFailureClient.renderDetail()
changeControl(recoveryFailureClient, 'creativeMode', true)
await recoveryOldButton.props.onClick()
recoveryFailureClient.renderDetail()
check('V05 Q04 独立恢复读取失败显示错误、无Saved且不新增第二条持久写', recoveryFailureClient.calls.length === 1 && recoveryFailureClient.calls[0].revision === 42 && recoveryFailureClient.recoveryReadAttempts === 1 && messageKind(recoveryFailureClient) === 'error')
latestClient.unmount()
staleClient.unmount()
recoveryFailureClient.unmount()

const surface = makeClientHarness(readySnapshot)
const surfaceView = surface.renderDetail()
check('V05 Q05 初始仅注册一份 plugins.bundle.config，且仅传 view=page 时表单可交互', surfaceView !== undefined && surfaceView.button !== undefined && surfaceView.button.props.disabled === false && surface.registerCalls['plugins.bundle.config'] === 1 && surface.registrations.length === 1)
const expectedBundleConfigOptions = { name: 'plugins.bundle.config', key: 'dsh-extra-plan', locale: 'dsh-extra-plan-settings' }
check('V05 Q05 bundle 配置槽注册项仅含 name/key/locale，键为包名', isDeepStrictEqual({ ...surfaceView?.entry.options }, expectedBundleConfigOptions))
const localeRegistration = surface.localeRegisters.find((item) => item.namespace === 'dsh-extra-plan-settings')
const localeDictionaries = localeRegistration === undefined ? {} : localeRegistration.dictionaries
const localeZhKeys = Object.keys(localeDictionaries.zh || {}).sort()
const localeEnKeys = Object.keys(localeDictionaries.en || {}).sort()
check('超时时长中英文标签保留单位提示', localeDictionaries.zh?.modelProbeTimeoutSeconds === '超时时长' && localeDictionaries.en?.modelProbeTimeoutSeconds === 'Timeout (seconds)')
const localeDictionaryOk = localeZhKeys.length > 0 && JSON.stringify(localeZhKeys) === JSON.stringify(localeEnKeys) && [localeDictionaries.zh, localeDictionaries.en].every((dict) => dict !== null && typeof dict === 'object' && Object.keys(dict).length === localeZhKeys.length && Object.values(dict).every((value) => typeof value === 'string' && value.trim() !== ''))
check('V03/V05 locale.register 与 ConfigForms/slot 实际 trace 输入正确', localeRegistration !== undefined && localeDictionaryOk && surface.configFormGets.includes('dsh-extra-plan-settings') && surface.configFormServes.some((names) => names.length === 1 && names[0] === 'dsh-extra-plan-settings') && isDeepStrictEqual(surface.slotInjectCalls, ['plugins.bundle.config']) && isDeepStrictEqual(surface.slotRegisterCalls, [expectedBundleConfigOptions]))
check('V05 Q05 bundle 配置表单自绘区块标题、描述与定位属性', (() => { const chrome = surface.detailChrome(); return chrome !== undefined && chrome.settingsCard.type === 'section' && chrome.settingsCard.props['data-plugin-section'] === 'dsh-extra-plan-settings-global' && chrome.settingsCard.children[0].type === 'h4' && chrome.settingsCard.children[0].children[0] === 'cardTitle' && chrome.settingsCard.children[1].type === 'p' && chrome.settingsCard.children[1].children[0] === 'cardDescription' })())
surface.rebuildSurfaces()
const rebuiltView = surface.renderDetail()
check('V05 Q05 effect 重建后累计注册两次且仅一份 bundle 配置表单可见', rebuiltView !== undefined && rebuiltView.button !== undefined && surface.registerCalls['plugins.bundle.config'] === 2 && surface.registrations.length === 1 && surface.registerDisposeCounts['plugins.bundle.config'] === 1)
const failedSurface = makeClientHarness(readySnapshot, true, true)
check('V05 Q05 bundle 配置槽注册失败时零注册、不崩溃且渲染为空', failedSurface.context.bundleConfigRegisterError?.message === 'bundle config register failed' && failedSurface.registerCalls['plugins.bundle.config'] === undefined && failedSurface.registrations.length === 0 && failedSurface.renderDetail() === undefined)

const lifecycle = makeClientHarness(readySnapshot)
lifecycle.renderDetail()
const rendersBeforeUnmount = lifecycle.renderStats.detailRenders + lifecycle.renderStats.formRenders
lifecycle.unmount()
const lifecycleCounts = { disposals: lifecycle.registrationDisposals, styleRemoves: lifecycle.styleRemoves, unsubscribes: lifecycle.unsubscribeCount }
lifecycle.unmount()
lifecycle.notify(snapshot43)
const rendersAfterNotify = lifecycle.renderStats.detailRenders + lifecycle.renderStats.formRenders
check('V05 Q05 卸载精确释放 bundle 配置槽 1 份、style=1、listener=0 且旧通知不 setState', lifecycle.activeListeners === 0 && lifecycle.unsubscribeCount === 1 && lifecycleCounts.disposals === 1 && lifecycle.registerDisposeCounts['plugins.bundle.config'] === 1 && lifecycle.styleRemoves === 1 && rendersAfterNotify === rendersBeforeUnmount && lifecycle.renderStats.postUnmountSetState === 0 && lifecycle.notificationCount === 1)
check('V05 Q05 重复dispose不增加任何释放计数', lifecycle.registrationDisposals === lifecycleCounts.disposals && lifecycle.styleRemoves === lifecycleCounts.styleRemoves && lifecycle.unsubscribeCount === lifecycleCounts.unsubscribes)
surface.unmount()
failedSurface.unmount()


// ── G5-NOREMOUNT：已保存的设置不提前改变当前 owner 的五份 definition ──
const { mountPresetSync, editSettingsConfig } = await import('../../lib/preset-sync.js')
{
  const fixture = makeSyncFixture()
  const editor = makeEditor({ ...syncValues, toolPresentationMode: 'native', gateWords: syncGateWords }, fixture.webPatch, { profileContext: fixture.webProfileContext })
  const definitions = []
  const counts = { register: 0, dispose: 0 }
  const tick = () => new Promise((resolve) => setImmediate(resolve))
  const open = () => start(editor, { mount: true, matrixStats: counts, plugin: async (_adapter, definition) => {
    definitions.push(definition)
    return { dispose() {} }
  } })
  const allMode = (items, mode) => items.length === 5 && items.every((item) => presetSettings.findPluginsRow(item.plugins, 'tool-executor-' + mode) !== null)
  const gateOf = (item) => presetSettings.findPluginsRow(item.plugins, 'extra-plan').config.gateWords
  let oldOwner, nextOwner
  try {
    oldOwner = await open()
    await tick()
    check('SETTINGS_INITIAL_NATIVE_5', allMode(definitions, 'native'))
    const row = editor.state.rows[0]
    const nextGateWords = { ...syncGateWords, routeMain: '辛' }
    await editSettingsConfig(editor, row.entry, { toolPresentationMode: 'ptc', modelProbeTimeoutSeconds: 7, gateWords: nextGateWords })
    const saved = JSON.parse(readFileSync(fixture.webPatch, 'utf8'))[0].config
    check('SETTINGS_SAVE_PTC_AND_HOT_VALUE_PERSISTED', editor.state.edits.length === 1 && saved.toolPresentationMode === 'ptc' && saved.modelProbeTimeoutSeconds === 7 && isDeepStrictEqual(saved.gateWords, nextGateWords))
    const live = createLiveConfig({ resolveDocumentTarget: () => ({ kind: 'workspace', path: fixture.webPatch }), getPathContext: () => createPathContext({ workspaceRoot: fixture.root }), fallbackDefaults: syncValues })
    check('SETTINGS_HOT_VALUE_VISIBLE_BEFORE_OWNER_RELOAD', live.get('modelProbeTimeoutSeconds', { session: { header: { cwd: fixture.root } } }) === 7)
    oldOwner.lifecycle.update()
    await tick()
    check('SETTINGS_ONLY_SAVE_ADAPTER_MOUNT_COUNT_5', counts.register === 5)
    check('SETTINGS_ONLY_SAVE_ADAPTER_REGISTER_0_DISPOSE_0', counts.dispose === 0 && oldOwner.proxy.applyError === undefined)
    let notifyReads = 0
    Object.defineProperty(row.entry.options.config, 'plannerModel', { enumerable: true, get() { notifyReads += 1; throw new Error('unexpected notification snapshot') } })
    editor.state.rows.push({ id: 'fixture-structural', config: { version: 2 } })
    oldOwner.lifecycle.update()
    await tick()
    check('SETTINGS_STRUCTURAL_EVENT_RETAINS_NATIVE_REGISTER_0_DISPOSE_0', counts.register === 5 && counts.dispose === 0 && allMode(definitions, 'native') && isDeepStrictEqual(gateOf(definitions[0]), syncGateWords))
    check('SETTINGS_NO_SUBSCRIBER_DOES_NOT_READ_NOTIFICATION_CONFIG', notifyReads === 0)
    row.entry.options.config = saved
    await oldOwner.lifecycle.cleanup()
    nextOwner = await open()
    await tick()
    check('SETTINGS_NEW_OWNER_APPLIES_PTC_AND_GATE_WORDS', counts.register === 10 && counts.dispose === 5 && allMode(definitions.slice(5), 'ptc') && isDeepStrictEqual(gateOf(definitions[5]), nextGateWords))
  } finally {
    for (const owner of [nextOwner, oldOwner]) {
      if (owner === undefined) continue
      await owner.lifecycle.cleanup()
      await owner.disposeRoot()
    }
    rmSync(fixture.root, { recursive: true, force: true })
  }
}

// 直接测试可选订阅入口：保持逐次、串行、隔离；订阅等待不挡住预设登记。
{
  const config = { ...syncValues, gateWords: syncGateWords }
  const rows = [{ entry: { options: { id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config } } }]
  const barrier = Promise.withResolvers()
  const snapshots = []
  const notificationErrors = []
  let update, registered = 0
  const tick = () => new Promise((resolve) => setImmediate(resolve))
  // 夹具作用域：mountPresetSync 只吃 lib/host 的 port，服务经 get 解析；
  // 宿主 ctx.plugin 同步交出可释放句柄，故 plugin 同步返回 handle（不得返回 Promise）。
  const syncScope = {
    get: (name) => (name === 'configEditor' ? { configuration: () => rows } : undefined),
    on(event, callback) {
      if (event === 'internal/update') update = callback
    },
    plugin() {
      registered += 1
      return { dispose() {} }
    },
  }
  const dispose = mountPresetSync(createHostPort(syncScope), {
    installAnchor: INSTALL_ANCHOR,
    async onSettledSettings(snapshot) {
      snapshots.push(structuredClone(snapshot))
      const first = snapshots.length === 1
      snapshot.values.modelProbeTimeoutSeconds = 29
      snapshot.gateWords.routeMain = '不应外泄'
      if (first) {
        await barrier.promise
        throw new Error('fixture subscriber rejection')
      }
    },
    onSettledError: (error, snapshot) => notificationErrors.push({ error, snapshot }),
  })
  try {
    await tick()
    config.modelProbeTimeoutSeconds = 8
    update()
    config.modelProbeTimeoutSeconds = 9
    update()
    await tick()
    check('SETTINGS_SUBSCRIBER_SERIAL_AND_MOUNT_INDEPENDENT', snapshots.length === 1 && registered === 5)
    barrier.resolve()
    await tick()
    const expected = [5, 8, 9].map((modelProbeTimeoutSeconds) => ({ values: { ...syncValues, modelProbeTimeoutSeconds }, gateWords: syncGateWords }))
    check('SETTINGS_SUBSCRIBER_ORDER_12_VALUES_6_WORDS_INDEPENDENT', isDeepStrictEqual(snapshots, expected) && isDeepStrictEqual(config.gateWords, syncGateWords))
    check('SETTINGS_SUBSCRIBER_FAILURE_REPORTS_UNMODIFIED_SNAPSHOT', notificationErrors.length === 1 && notificationErrors[0].error.message === 'fixture subscriber rejection' && isDeepStrictEqual(notificationErrors[0].snapshot, expected[0]))
  } finally {
    barrier.resolve()
    await dispose()
  }
}

// ── G5-BACKFILL：首启登记、官方通知与宿主写锁/调和交接分别取证 ──
{
  const ids = ['extra-plan', 'extra-plan-executor', 'extra-plan-planner', 'extra-plan-reviewer', 'extra-plan-prober']
  const makeOperation = (changes = {}) => ({ target: 'dsh-extra-plan', phase: 'settled', stage: 'enable', enabled: true, application: 'applied', reason: 'bundle', ...changes })
  const asset = parsePresetYaml(readFileSync(join(REPO_ROOT, 'assets/presets/extra-plan/preset-definition.generated.yml'), 'utf8'))
  const gateOf = (definition) => definition.plugins.find((row) => row.id === 'extra-plan-group')?.config.find((row) => row.id === 'extra-plan')?.config.gateWords
  const defaultGateWords = gateOf(asset)
  if (defaultGateWords === undefined) throw new Error('G5-BACKFILL 缺少主预设资产词表')
  async function until(promise, label) {
    let timer
    try {
      return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('G5-BACKFILL 等待超时：' + label)), 5000) })])
    } finally { clearTimeout(timer) }
  }
  for (const scenario of ['save', 'complete-in-lock', 'retired', 'replaced', 'disabled', 'duplicate', 'failure']) {
    const fixture = makeSyncFixture()
    const inherited = { toolPresentationMode: 'ptc', inheritedOnly: 'not locally owned' }
    const editor = makeEditor({}, fixture.webPatch, { layers: { inherited }, profileContext: fixture.webProfileContext })
    writeFileSync(fixture.webPatch, '[]\n', 'utf8')
    let expectedBytes = readFileSync(fixture.webPatch)
    const entered = Promise.withResolvers()
    const enterLock = Promise.withResolvers()
    const committed = Promise.withResolvers()
    const reconcile = Promise.withResolvers()
    const observed = Promise.withResolvers()
    const diagnostics = []
    const opened = []
    let editCalls = 0
    let editFulfilled = false
    const originalEdit = editor.edit
    const secret = 'backfill-private-sentinel'
    editor.edit = async (entry, change) => {
      editCalls += 1
      entered.resolve()
      await enterLock.promise
      if (scenario === 'failure') throw new Error(secret)
      await originalEdit(entry, change)
      committed.resolve()
      // 模拟写盘后，宿主仍必须等待旧 owner 卸载及新 owner 注册再兑现 edit。
      await reconcile.promise
      editFulfilled = true
    }
    editor.state.beforeEdit = (row, persist) => {
      if (scenario === 'save' || scenario === 'complete-in-lock') {
        row.override = scenario === 'save'
          ? { plannerModel: secret, gateWords: syncGateWords, exploreBudget: 'invalid', ownLocal: 'keep' }
          : { ...syncValues, gateWords: syncGateWords }
        row.entry.options.config = structuredClone(row.override)
        persist(row.override)
        expectedBytes = readFileSync(fixture.webPatch)
      }
      if (scenario === 'replaced') row.entry = structuredClone(row.entry)
      if (scenario === 'disabled') row.entry.options.disabled = true
      if (scenario === 'duplicate') editor.state.rows.push(structuredClone(row))
    }
    const openOwner = async () => {
      const definitions = []
      const released = []
      const ready = Promise.withResolvers()
      const run = await start(editor, { mount: true, plugin: async (_adapter, definition) => {
        definitions.push(definition)
        if (definitions.length === 5) ready.resolve()
        return { dispose: async () => { released.push(definition.id) } }
      } })
      opened.push(run)
      await until(ready.promise, scenario + ' 注册五份预设')
      return { ...run, definitions, released }
    }
    const oldInfo = console.info
    const oldWarn = console.warn
    const capture = (log) => (...args) => {
      const text = args.map(String).join(' ')
      if (text.startsWith('[dsh-extra-plan] settings backfill ')) {
        diagnostics.push(text)
        observed.resolve(text)
      }
      log(...args)
    }
    console.info = capture(oldInfo)
    console.warn = capture(oldWarn)
    try {
      const owner = await openOwner()
      const notify = owner.lifecycle.operation
      if (typeof notify !== 'function') throw new Error('G5-BACKFILL 缺少启用监听')
      if (scenario === 'save') {
        check('G5-BACKFILL 首启无通知/无本地配置：按序注册主+四角色且零 edit', isDeepStrictEqual(owner.definitions.map((def) => def.id), ids) && editCalls === 0 && readFileSync(fixture.webPatch).equals(expectedBytes))
        check('G5-BACKFILL 首启保留合法 ptc 投影且从资产回落 gateWords', owner.definitions.every((def) => presetSettings.findPluginsRow(def.plugins, 'tool-executor-ptc') !== null && presetSettings.findPluginsRow(def.plugins, 'tool-executor-native') === null) && isDeepStrictEqual(gateOf(owner.definitions[0]), defaultGateWords))
        check('G5-BACKFILL 注入 child 采用普通全局监听选项', owner.lifecycle.operationOptions?.global === true)
        for (const changes of [{ target: 'unrelated' }, { phase: 'started' }, { stage: 'install' }, { reason: 'plugin' }, { enabled: false }, { application: 'restart-required' }, { application: 'failed' }]) notify(makeOperation(changes))
        await new Promise((resolve) => setImmediate(resolve))
        check('G5-BACKFILL 无关、未启用、started、待重启及失败通知零 edit/零诊断', editCalls === 0 && diagnostics.length === 0)
      }
      const operation = makeOperation({ reason: scenario === 'save' ? 'bundle' : 'install' })
      check('G5-BACKFILL ' + scenario + ' 通知不返回补写 Promise', notify(operation) === undefined)
      await until(entered.promise, scenario + ' 到达锁前')
      if (scenario === 'save') notify(operation)
      if (scenario === 'retired') await until(owner.lifecycle.cleanup(), '锁内回调前卸载')
      if (scenario === 'failure' || scenario === 'save') {
        editor.state.rows.push({ id: 'fixture-structural', name: 'fixture-structural' })
        owner.lifecycle.update()
        await new Promise((resolve) => setImmediate(resolve))
        check('G5-BACKFILL ' + scenario + ' 补写在途仍保留五项且只发起一次 edit', editCalls === 1 && isDeepStrictEqual(owner.definitions.map((def) => def.id), ids) && owner.released.length === 0)
      }
      enterLock.resolve()
      if (scenario === 'save') {
        await until(committed.promise, '写盘后等待宿主调和')
        await until(owner.lifecycle.cleanup(), '写盘未兑现时关闭旧 owner')
        check('G5-BACKFILL edit 等宿主调和时旧 owner 已逆序卸载且解除监听', !editFulfilled && diagnostics.length === 0 && owner.lifecycle.operation === undefined && owner.lifecycle.operationOffs === 1 && isDeepStrictEqual(owner.released, ids.slice().reverse()))
        const next = await openOwner()
        check('G5-BACKFILL 新 owner 能先于旧 edit 兑现注册五份', !editFulfilled && isDeepStrictEqual(next.definitions.map((def) => def.id), ids) && isDeepStrictEqual(gateOf(next.definitions[0]), syncGateWords))
        const expected = { ...presetSettings.createDefaultSettings(), toolPresentationMode: 'ptc', plannerModel: secret, gateWords: syncGateWords, ownLocal: 'keep' }
        check('G5-BACKFILL 重复通知仅补写一次，锁内合法值/自有字段保留、非法值回落', editCalls === 1 && editor.state.edits.length === 1 && isDeepStrictEqual(JSON.parse(readFileSync(fixture.webPatch, 'utf8'))[0].config, expected))
        reconcile.resolve()
      }
      const message = await until(observed.promise, scenario + ' 诊断')
      const status = scenario === 'save' ? 'saved' : scenario === 'failure' ? 'failed' : 'skipped'
      check('G5-BACKFILL ' + scenario + ' 只报告真实结局和耗时，不输出值', new RegExp('^\\[dsh-extra-plan\\] settings backfill status=' + status + ' elapsedMs=\\d+$').test(message) && diagnostics.length === 1 && editFulfilled === (status === 'saved'))
      if (status !== 'saved') check('G5-BACKFILL ' + scenario + ' 保持零实际写', editor.state.edits.length === 0 && readFileSync(fixture.webPatch).equals(expectedBytes))
      if (scenario === 'failure') check('G5-BACKFILL 保存失败不释放已经注册的五份', owner.definitions.length === 5 && owner.released.length === 0 && editor.state.edits.length === 0)
      if (scenario === 'retired') {
        // 绕过 off 主动重放旧闭包，验证失效实例本身也拒绝启动。
        notify(operation)
        await new Promise((resolve) => setImmediate(resolve))
        check('G5-BACKFILL 卸载后旧通知零新 edit/零新诊断', owner.lifecycle.operation === undefined && owner.lifecycle.operationOffs === 1 && editCalls === 1 && diagnostics.length === 1)
      }
    } finally {
      enterLock.resolve()
      reconcile.resolve()
      console.info = oldInfo
      console.warn = oldWarn
      for (const run of opened) {
        await until(run.lifecycle.cleanup(), scenario + ' 清理 child')
        await until(run.disposeRoot(), scenario + ' 清理 root')
      }
      rmSync(fixture.root, { recursive: true, force: true })
    }
  }
}

// ── G5：仅规范设置行参与同步；单个 fiber 释放失败不短路 ──
{
  const fixture = makeSyncFixture()
  const legacyEditor = makeEditor({ ...syncValues, gateWords: syncGateWords }, fixture.webPatch, { profileContext: fixture.webProfileContext })
  legacyEditor.state.rows[0].entry.options.name = '@local/dsh-extra-plan/settings'
  const before = readFileSync(fixture.webPatch)
  const stats = { register: 0, dispose: 0 }
  const run = await start(legacyEditor, { mount: true, matrixStats: stats })
  try {
    await new Promise((resolve) => setImmediate(resolve))
    check('G5 仅有旧别名即使设置完整也不挂载、不写配置', stats.register === 0 && legacyEditor.state.edits.length === 0 && readFileSync(fixture.webPatch).equals(before))
  } finally {
    if (typeof run.lifecycle.cleanup === 'function') await run.lifecycle.cleanup()
    await run.disposeRoot()
    rmSync(fixture.root, { recursive: true, force: true })
  }
}
// 预检异常可由下一次同结构通知触发；一旦开始注册，异常不允许自动再试。
for (const preflightFailure of [true, false]) {
  const config = { ...syncValues, gateWords: syncGateWords }
  const rows = [{ entry: { options: { id: 'dsh-extra-plan-settings', name: 'dsh-extra-plan/settings', config } } }]
  if (preflightFailure) Object.defineProperty(config, 'plannerModel', { configurable: true, enumerable: true, get() { throw new Error('fixture preflight failure') } })
  const attempts = [], released = [], diagnostics = []
  let update
  let reads = 0
  const tick = () => new Promise((resolve) => setImmediate(resolve))
  // 夹具作用域：mountPresetSync 只吃 lib/host 的 port；宿主 ctx.plugin 同步登记，登记失败即同步抛错，
  // 故失败注入点仍在这一登记回调里。
  const syncScope = {
    get: (name) => (name === 'configEditor' ? { configuration: () => { reads += 1; return rows } } : undefined),
    on(event, callback) {
      if (event === 'internal/update') update = callback
    },
    plugin(_adapter, definition) {
      attempts.push(definition.id)
      if (!preflightFailure && attempts.length === 2) throw new Error('fixture register rejection')
      return { dispose() { released.push(definition.id) } }
    },
  }
  const dispose = mountPresetSync(createHostPort(syncScope), { installAnchor: INSTALL_ANCHOR, onAdapterError: (diagnostic) => diagnostics.push(diagnostic) })
  try {
    await tick()
    await tick()
    if (preflightFailure) {
      check('G5 首挂预检失败：零登记、零自循环、initialMount', attempts.length === 0 && reads === 1 && isDeepStrictEqual(diagnostics, [{ phase: 'initialMount', message: 'fixture preflight failure' }]))
      Object.defineProperty(config, 'plannerModel', { value: syncValues.plannerModel, enumerable: true })
    } else {
      check('G5 第二项失败：仅释放已获句柄，initialMount 带失败 ID', isDeepStrictEqual(attempts, ['extra-plan', 'extra-plan-executor']) && isDeepStrictEqual(released, ['extra-plan']) && isDeepStrictEqual(diagnostics, [{ phase: 'initialMount', message: 'mount extra-plan-executor failed: fixture register rejection' }]))
    }
    update()
    update()
    await tick()
    check(preflightFailure ? 'G5 同结构通知安全重试并合并在途请求' : 'G5 登记结果不确定：后续通知不再读配置或重试', attempts.length === (preflightFailure ? 5 : 2) && reads === (preflightFailure ? 2 : 1) && diagnostics.length === 1)
    update()
    await tick()
    check('G5 ' + (preflightFailure ? '补挂完成' : '登记不确定') + ' 后续通知不新增登记或释放', attempts.length === (preflightFailure ? 5 : 2) && released.length === (preflightFailure ? 0 : 1))
  } finally { await dispose() }
}
for (const cancelMount of [false, true]) {
  const fixture = makeSyncFixture()
  const editor = makeEditor({ ...syncValues, gateWords: syncGateWords }, fixture.webPatch, { profileContext: fixture.webProfileContext })
  const attempted = []
  const stats = { register: 0, dispose: 0 }
  const firstError = new Error('fixture disposer rejection')
  let reached
  const target = cancelMount ? 3 : 5
  const started = new Promise((resolve) => { reached = resolve })
  let cancelDispose
  const run = await start(editor, { mount: true, matrixStats: stats, plugin: () => {
    // 宿主 ctx.plugin 同步交出可释放句柄：登记阶段同步执行，等待语义落在 handle.dispose 上。
    const index = stats.register
    if (index === target) {
      reached()
      // 取消挂载：卸载可以在宿主登记回调里同步发生（卸载从不排队等挂载）。此时登记点必须在下一项
      // 之前停下，只交出已获句柄、剩余项不再登记；夹具留下这次卸载的 Promise，用来等待在途结算。
      if (cancelMount) cancelDispose = run.lifecycle.cleanup()
    }
    return { dispose: async () => {
      attempted.push(index)
      if (index === target) throw firstError
    } }
  } })
  try {
    await started
    if (!cancelMount) {
      // reached 只代表第五项 plugin 已进入；等句柄交回 owner，才是真正的正常卸载。
      await new Promise((resolve) => setImmediate(resolve))
    }
    // 取消分支的卸载已在登记回调里发起，这里等同一份在途结算；正常分支在此发起卸载。
    const closing = Promise.resolve(cancelMount ? cancelDispose : run.lifecycle.cleanup()).catch((error) => error)
    const outcome = await closing
    const expected = Array.from({ length: target }, (_, i) => target - i)
    check('G5 ' + (cancelMount ? '取消挂载' : '正常卸载') + ' 中首个 disposer 失败仍尝试剩余逆序释放', stats.register === target && stats.dispose === target && attempted.join(',') === expected.join(','))
    check('G5 ' + (cancelMount ? '取消挂载' : '正常卸载') + ' 保留首错诊断且重复关闭不再释放', (cancelMount ? outcome === undefined : outcome === firstError) && await run.lifecycle.cleanup() === undefined && attempted.length === target)
  } finally {
    await run.disposeRoot()
    rmSync(fixture.root, { recursive: true, force: true })
  }
}

// ── B07-M：共享句柄最后释放与回调内重挂 ──
{
  const Group = () => {}
  const loader = { builtins: { group: Group } }
  const calls = []
  const registrations = []
  const firstConfig = { client: 'first' }
  let finishOld
  const oldRelease = new Promise((resolve) => { finishOld = resolve })
  let a, b, c, reentered
  const plugin = (definition, config) => {
    const generation = registrations.push({ definition, config })
    calls.push('register#' + generation)
    return { dispose() {
      calls.push('dispose#' + generation)
      if (generation !== 1 || reentered !== undefined) return undefined
      reentered = []
      reentered.push(a.dispose(), b.dispose())
      c = mountPlugin(portB, Group)
      return oldRelease
    } }
  }
  const portA = createHostPort({ loader, plugin })
  const portB = createHostPort({ loader, plugin })
  a = mountPlugin(portA, Group, firstConfig)
  b = mountPlugin(portB, Group, { client: 'second' })
  check('B07-M1 两冻结句柄共享一次首次配置登记', registrations.length === 1 && registrations[0]?.definition === Group && registrations[0]?.config === firstConfig
    && a !== b && [a, b].every((h) => Object.isFrozen(h) && isDeepStrictEqual(Reflect.ownKeys(h), ['dispose'])))
  const first = a.dispose()
  const firstAgain = a.dispose()
  check('B07-M2 非末次及重复释放返回 undefined 并不卸载', first === undefined && firstAgain === undefined && isDeepStrictEqual(calls, ['register#1']))
  let closing, beforeSettled
  try {
    closing = b.dispose()
    const lastAgain = b.dispose()
    beforeSettled = calls.slice()
    check('B07-M3 末次返回 Promise 且旧代只卸载一次，重复和重入旧柄无效', closing instanceof Promise && lastAgain === undefined
      && isDeepStrictEqual(reentered, [undefined, undefined]) && calls.filter((entry) => entry === 'dispose#1').length === 1)
  } finally {
    finishOld()
  }
  await closing
  const obsolete = [a.dispose(), b.dispose()]
  const beforeCurrentRelease = calls.slice()
  const currentClosing = c?.dispose()
  await currentClosing
  const expectedOrder = ['register#1', 'dispose#1', 'register#2']
  check('B07-M4 旧代未结算已重挂新代，旧柄无效且两代各卸一次', isDeepStrictEqual(beforeSettled, expectedOrder)
    && isDeepStrictEqual(obsolete, [undefined, undefined]) && isDeepStrictEqual(beforeCurrentRelease, expectedOrder)
    && c !== a && c !== b && currentClosing instanceof Promise && isDeepStrictEqual(calls, [...expectedOrder, 'dispose#2']),
  [...expectedOrder, 'dispose#2'], calls)
  const Ordinary = () => {}
  const independentStart = calls.length
  const left = mountPlugin(portA, Ordinary)
  const right = mountPlugin(portB, Ordinary)
  const leftClose = left.dispose()
  const rightClose = right.dispose()
  const independentRepeats = [left.dispose(), right.dispose()]
  await Promise.all([leftClose, rightClose])
  check('B07-M5 非 Group 两次独立登记、重复释放无效且分别卸载一次', left !== right && leftClose instanceof Promise && rightClose instanceof Promise
    && isDeepStrictEqual(independentRepeats, [undefined, undefined])
    && isDeepStrictEqual(calls.slice(independentStart), ['register#3', 'register#4', 'dispose#3', 'dispose#4']))
}

// ── G5-HOSTPROXY：hostProxy 缺 configEditor 时 get-only 与 child 降级回调 ──
{
  const getOnlyFixture = makeSyncFixture()
  const getOnlyEditor = makeEditor({ ...syncValues, gateWords: syncGateWords }, getOnlyFixture.webPatch, { profileContext: getOnlyFixture.webProfileContext })
  const getOnlyRun = await start(getOnlyEditor, { mount: true, hostProxyMode: 'get-only/no-op-inject' })
  try {
    const getOnlyCallbacks = getOnlyRun.proxy.injectRequests.filter((item) => item.deps[0] === 'configEditor' && item.outcome.startsWith('callback')).length
    check('HOST-PROXY get-only：ctx.get 可解析 editor 但 inject 不回调', getOnlyRun.proxy.readViaGet() === getOnlyEditor && getOnlyCallbacks === 0)
  } finally {
    await getOnlyRun.disposeRoot()
    rmSync(getOnlyFixture.root, { recursive: true, force: true })
  }
  const childMissingFixture = makeSyncFixture()
  const childMissingEditor = makeEditor({ ...syncValues, gateWords: syncGateWords }, childMissingFixture.webPatch, { profileContext: childMissingFixture.webProfileContext })
  const childMissingRun = await start(childMissingEditor, { mount: true, hostProxyMode: 'child-missing-configEditor' })
  try {
    const childMissingCallbacks = childMissingRun.proxy.injectRequests.filter((item) => item.deps[0] === 'configEditor' && item.outcome.startsWith('callback')).length
    check('HOST-PROXY child 缺 configEditor：降级回调一次且 identity=missing', childMissingRun.proxy.readViaGet() === childMissingEditor && childMissingRun.proxy.childServiceIdentity === 'missing' && childMissingCallbacks === 1)
  } finally {
    if (typeof childMissingRun.lifecycle.cleanup === 'function') await childMissingRun.lifecycle.cleanup()
    await childMissingRun.disposeRoot()
    rmSync(childMissingFixture.root, { recursive: true, force: true })
  }
}

// ── G5-WORKER：root effect 独立生命周期、apply/API 非阻塞与幂等卸载 ──
{
  const lifecycleFixture = makeSyncFixture()
  const lifecycleEditor = makeEditor({ ...syncValues, gateWords: syncGateWords }, lifecycleFixture.webPatch, { profileContext: lifecycleFixture.webProfileContext })
  const lifecycleRun = await start(lifecycleEditor, { mount: true })
  const childCleanupBefore = lifecycleRun.lifecycle.cleanup
  try {
    check('G5-WORKER 设置apply后不抛错且root可清理', lifecycleRun.proxy.applyError === undefined && typeof lifecycleRun.disposeRoot === 'function')
    const firstDispose = lifecycleRun.disposeRoot()
    const secondDispose = lifecycleRun.disposeRoot()
    check('G5-WORKER root disposer重复调用幂等且共享Promise', firstDispose === secondDispose)
    let disposeError
    try { await firstDispose } catch (error) { disposeError = error }
    check('G5-WORKER root disposer等待后台退出且无清理错误', disposeError === undefined)
    check('G5-WORKER root清理独立于configEditor子effect', typeof childCleanupBefore === 'function' && lifecycleRun.lifecycle.cleanup === childCleanupBefore)
  } finally {
    await lifecycleRun.disposeRoot()
    if (typeof lifecycleRun.lifecycle.cleanup === 'function') await lifecycleRun.lifecycle.cleanup()
    await new Promise((resolve) => lifecycleRun.server.close(resolve))
    rmSync(lifecycleFixture.root, { recursive: true, force: true })
  }
}

// ── G5-R5：Worker 忙算期间的回环 HTTP、自然退出与构造失败 ──
{
  const workerThreads = createRequire(import.meta.url)('node:worker_threads')
  const originalWorker = workerThreads.Worker
  const busyFixture = makeSyncFixture()
  const busyWorkerFile = join(busyFixture.root, 'settings-busy-worker.mjs')
  const busyWorkerSource = [
    "import { parentPort, threadId, workerData } from 'node:worker_threads'",
    "const cancel = new Int32Array(workerData.cancelBuffer)",
    "const allowExit = new Int32Array(workerData.exitBuffer)",
    "const send = (type, data = {}) => parentPort.postMessage({ type, version: 1, id: workerData.id, threadId, ...data })",
    "send('ready')",
    "parentPort.once('message', (message) => {",
    "  if (message.type !== 'run') { parentPort.close(); return }",
    "  let progress = 0",
    "  let progressSent = false",
    "  do {",
    "    for (let index = 0; index < 50000; index += 1) progress = (progress + index) & 65535",
    "    if (progress >= 0 && !progressSent) { progressSent = true; send('running') }",
    "  } while (Atomics.load(cancel, 0) === 0)",
    "  send('result', { result: { status: 'cancelled', reason: 'cancel-requested' } })",
    "  Atomics.wait(allowExit, 0, 0)",
    "  parentPort.close()",
    "})",
  ].join('\n')
  writeFileSync(busyWorkerFile, busyWorkerSource, 'utf8')
  const exitGate = new Int32Array(new SharedArrayBuffer(4))
  const releaseExit = () => { Atomics.store(exitGate, 0, 1); Atomics.notify(exitGate, 0) }
  const running = Promise.withResolvers()
  const result = Promise.withResolvers()
  const exited = Promise.withResolvers()
  const events = []
  const body = 'settings-worker-http-ok'
  const server = createServer((_request, response) => response.writeHead(200, { 'content-type': 'text/plain' }).end(body))
  let worker, cancel, exitCode, busyRun, startup, dispose, disposed
  let stage = 'listen'
  const BusyWorker = class extends originalWorker {
    constructor(_url, options) {
      super(busyWorkerFile, { ...options, workerData: { ...options.workerData, exitBuffer: exitGate.buffer } })
      worker = this
      cancel = new Int32Array(options.workerData.cancelBuffer)
      this.on('message', ({ type }) => {
        if (type === 'running') { events.push(type); running.resolve() }
        if (type === 'result') { events.push(type); result.resolve() }
      })
      this.once('exit', (code) => { exitCode = code; events.push('exit'); exited.resolve(code) })
    }
  }
  try {
    await withinFixtureDeadline(new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', resolve)
    }), stage)
    workerThreads.Worker = BusyWorker
    syncBuiltinESMExports()
    const editor = makeEditor({ ...syncValues, gateWords: syncGateWords }, busyFixture.webPatch, { profileContext: busyFixture.webProfileContext })
    stage = 'apply/running'
    startup = start(editor, { mount: true, caseId: 'worker-busy-http' })
    busyRun = await withinFixtureDeadline(startup, stage)
    await withinFixtureDeadline(running.promise, stage)
    stage = 'http'
    const response = await fetch('http://127.0.0.1:' + server.address().port + '/', { signal: AbortSignal.timeout(5000) })
    const http = { status: response.status, body: await response.text(), cancelRequested: Atomics.load(cancel, 0), exitCode: exitCode ?? null }
    events.push('http')
    const expectedHttp = { status: 200, body, cancelRequested: 0, exitCode: null }
    check('G5-R5 忙算中实际收到完整回环响应', isDeepStrictEqual(http, expectedHttp), expectedHttp, http)
    stage = 'result/exit/dispose'
    events.push('cancel')
    dispose = busyRun.disposeRoot()
    check('G5-R5 settings busy root dispose幂等', dispose === busyRun.disposeRoot())
    disposed = dispose.then(() => { events.push('dispose'); return exitCode })
    disposed.catch(() => {})
    await withinFixtureDeadline(result.promise, stage)
    await new Promise((resolve) => setImmediate(resolve))
    const held = { exitSeen: exitCode !== undefined, disposeSeen: events.includes('dispose') }
    check('G5-R5 Worker 已返回 result 但未退出时 dispose 待定', !held.exitSeen && !held.disposeSeen, { exitSeen: false, disposeSeen: false }, held)
    releaseExit()
    const exitAtDispose = await withinFixtureDeadline(disposed, stage)
    const expectedEvents = ['running', 'http', 'cancel', 'result', 'exit', 'dispose']
    check('G5-R5 dispose 兑现时已观察自然 Worker exit(0)', exitAtDispose === 0 && isDeepStrictEqual(events, expectedEvents), { exitCode: 0, events: expectedEvents }, { exitCode: exitAtDispose, events })
    console.log('SETTINGS_BUSY_HTTP=' + JSON.stringify({ http, held, exitAtDispose, events }))
  } catch (error) {
    checkUnexpected('G5-R5 忙算夹具 ' + stage, error)
  } finally {
    if (cancel !== undefined) Atomics.store(cancel, 0, 1)
    releaseExit()
    if (worker !== undefined && exitCode === undefined) {
      try { await withinFixtureDeadline(exited.promise, 'worker cleanup') }
      catch (error) { checkUnexpected('G5-R5 Worker 清理', error); await worker.terminate() }
    }
    try {
      if (startup !== undefined) {
        busyRun ??= await withinFixtureDeadline(startup, 'apply cleanup')
        await withinFixtureDeadline(busyRun.disposeRoot(), 'dispose cleanup')
        if (typeof busyRun.lifecycle?.cleanup === 'function') await busyRun.lifecycle.cleanup()
      }
    } catch (error) { checkUnexpected('G5-R5 root 清理', error) }
    finally {
      workerThreads.Worker = originalWorker
      syncBuiltinESMExports()
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
      rmSync(busyFixture.root, { recursive: true, force: true })
    }
  }
  const failedWorkerFixture = makeSyncFixture()
  const failedWorkerLedgerDir = join(failedWorkerFixture.root, 'logs', 'dsh-extra-plan')
  const failedWorkerSharedLogNames = ['extra-plan-agent-errors.jsonl', 'extra-plan-anchored.jsonl', 'extra-plan-request-errors.jsonl']
  mkdirSync(failedWorkerLedgerDir, { recursive: true })
  for (const [index, name] of failedWorkerSharedLogNames.entries()) writeFileSync(join(failedWorkerLedgerDir, name), JSON.stringify({ fixture: 'settings-shared-log', index }) + '\n', 'utf8')
  const failedWorkerSharedLogSnapshot = failedWorkerSharedLogNames.map((name) => {
    const target = join(failedWorkerLedgerDir, name)
    return { name, bytes: readFileSync(target), mtimeMs: statSync(target).mtimeMs }
  })
  const failedWorkerSharedLogsUnchanged = () => failedWorkerSharedLogSnapshot.every(({ name, bytes, mtimeMs }) => {
    const target = join(failedWorkerLedgerDir, name)
    return existsSync(target) && statSync(target).mtimeMs === mtimeMs && readFileSync(target).equals(bytes)
  })
  const failedWorkerArchive = join(failedWorkerLedgerDir, 'extra-plan-usage-ledger.jsonl')
  const failedWorkerDiagnostic = join(failedWorkerLedgerDir, 'extra-plan-usage-errors.jsonl')
  const failedWorkerEditor = makeEditor({ ...syncValues, gateWords: syncGateWords }, failedWorkerFixture.webPatch, { profileContext: failedWorkerFixture.webProfileContext })
  const failureWarnings = []
  const previousWarn = console.warn
  let failedWorkerRun
  try {
    workerThreads.Worker = class {
      constructor() { throw new Error('g5-settings-worker-construction') }
    }
    syncBuiltinESMExports()
    console.warn = (...args) => { failureWarnings.push(args.map(String).join(' ')); previousWarn(...args) }
    failedWorkerRun = await start(failedWorkerEditor, { mount: true, caseId: 'worker-construction' })
    await new Promise((resolve) => setImmediate(resolve))
    check('G5-R5 settings构造失败后告警且无同步归档兜底', failureWarnings.some((line) => line.includes('startup archive failed') && line.includes('worker-create-failed')) && !existsSync(failedWorkerArchive) && !existsSync(failedWorkerDiagnostic) && failedWorkerSharedLogsUnchanged())
    console.log('SETTINGS_WORKER_CREATE_FAILURE=' + JSON.stringify({ warned: failureWarnings.some((line) => line.includes('worker-create-failed')), ledgerProduced: existsSync(failedWorkerArchive), errorsProduced: existsSync(failedWorkerDiagnostic), sharedLogsUnchanged: failedWorkerSharedLogsUnchanged() }))
  } catch (error) {
    checkUnexpected('G5-R5 构造失败夹具 apply', error)
  } finally {
    console.warn = previousWarn
    workerThreads.Worker = originalWorker
    syncBuiltinESMExports()
    if (failedWorkerRun !== undefined) {
      try { await failedWorkerRun.disposeRoot() } catch {}
      if (typeof failedWorkerRun.lifecycle?.cleanup === 'function') await failedWorkerRun.lifecycle.cleanup()
      await new Promise((resolve) => failedWorkerRun.server.close(resolve))
    }
    rmSync(failedWorkerFixture.root, { recursive: true, force: true })
  }
  const earlyFixture = makeSyncFixture()
  const earlyEditor = makeEditor({ ...syncValues, gateWords: syncGateWords }, earlyFixture.webPatch, { profileContext: earlyFixture.webProfileContext })
  let earlyError
  try {
    await start(earlyEditor, { mount: true, hostProxyMode: 'inject-throws', caseId: 'early-inject-failure' })
  } catch (error) {
    earlyError = error
  } finally {
    rmSync(earlyFixture.root, { recursive: true, force: true })
  }
  check('G5-R5 默认allowApplyError=false先保留inject-error再完成root清理', earlyError?.message === 'inject-error' && earlyError?.cleanupError === undefined)
  console.log('EARLY_APPLY_ERROR_CLEANUP=' + JSON.stringify({ message: earlyError?.message, cleanupError: earlyError?.cleanupError }))
}
check('G5-R5 root cleanupError统一进入最终FAIL计数', rootCleanupErrors.length === 0)
for (const [index, error] of rootCleanupErrors.entries()) {
  const detail = String(error?.stack ?? error)
  recordTestAnomaly('清理异常', 'G5-R5 root ' + (index + 1), error?.message ?? String(error), { detail })
  output.error(detail)
}

// ── G3：diagnostic prune 全局 owner 调度生命周期隔离取证 ──
{
  const cleanupFixture = makeSyncFixture()
  const errorFixture = makeSyncFixture()
  const cleanupLogDir = join(cleanupFixture.root, 'logs', 'dsh-extra-plan')
  const cleanupLogPath = join(cleanupLogDir, 'extra-plan-anchored.jsonl')
  const errorLogDir = join(errorFixture.root, 'logs', 'dsh-extra-plan')
  const errorLogPath = join(errorLogDir, 'extra-plan-anchored.jsonl')
  const expiredRow = JSON.stringify({ ts: '2000-01-01T00:00:00.000Z', fixture: 'g3-cleanup' }) + String.fromCharCode(10)
  mkdirSync(cleanupLogDir, { recursive: true })
  mkdirSync(errorLogDir, { recursive: true })
  writeFileSync(cleanupLogPath, expiredRow, 'utf8')
  writeFileSync(errorLogPath, expiredRow, 'utf8')
  const timerQueue = []
  const timerStats = { scheduled: 0, cleared: 0, callbackRuns: 0, lateCallbackRuns: 0 }
  const originalSetTimeout = globalThis.setTimeout
  const originalClearTimeout = globalThis.clearTimeout
  const originalWarn = console.warn
  const warningLines = []
  const cleanupErrors = []
  const activeRuns = new Set()
  const observedRuns = []
  const fsProbe = createFsAccessProbe([
    { name: 'cleanup', root: cleanupFixture.root },
    { name: 'cleanup-diagnostic', root: cleanupLogDir },
    { name: 'error', root: errorFixture.root },
  ])
  const renameCounts = { cleanup: 0, error: 0 }
  const normalizeProbePath = (value) => {
    const path = probePath(value)
    return process.platform === 'win32' ? path?.toLowerCase() : path
  }
  let originalRename, originalReaddir, originalReadStream, pruneHold
  let errorReaddir = false
  let probesInstalled = false
  let closeCleanupRun
  const nextPendingTimer = () => {
    let pending
    for (const item of timerQueue) if (!item.fired && !item.cancelled) pending = item
    return pending
  }
  const fireTimer = (item, late = false) => {
    if (item === undefined) return
    item.invoke(late)
  }
  // 诊断清理状态的唯一真源已收进 lib/host/prune-state.js（模块级 WeakMap，key 是真 root，root 上不再写符号键）。
  // 夹具按同一 root 身份另取一条 host port 的 rootToken（scope-registry 的 root→token 映射对同 root 幂等、只读），
  // 再经 pruneStateOf(token) 取到与实现同一份状态实例——观察口径等价。
  const diagnosticStateOf = (root) => {
    if (root === null || (typeof root !== 'object' && typeof root !== 'function')) return undefined
    try { return pruneStateOf(createHostPort({ root, get: () => undefined }).rootToken()) } catch { return undefined }
  }
  const diagnosticKeyOf = (fixture) => {
    const normalized = resolve(fixture.root)
    return process.platform === 'win32' ? normalized.toLowerCase() : normalized
  }
  const cleanupRecordOf = (root, fixture) => {
    const state = diagnosticStateOf(root)
    return state instanceof Map ? state.get(diagnosticKeyOf(fixture)) : undefined
  }
  const waitForCleanupRecord = async (root, fixture) => {
    const record = cleanupRecordOf(root, fixture)
    if (record === undefined || record.promise === null || record.promise === undefined) return { record, done: false }
    await record.promise
    return { record, done: record.status === 'done' }
  }
  const createCleanupAppReady = () => {
    const state = { listeners: [], cancels: 0, commits: 0 }
    const service = {
      onReady(listener) {
        state.listeners.push(listener)
        return () => { state.cancels += 1 }
      },
      commit() {
        state.commits += 1
        for (const listener of [...state.listeners]) listener()
      },
    }
    // 首个 owner 先注册共享裁剪，再注册自己的归档。G3 单独触发裁剪，G5 测真实 commit 扇出。
    return { service, state, signalPrune: () => state.listeners[0]?.() }
  }
  try {
    console.warn = (...args) => { warningLines.push(args.map(String).join(' ')) }
    globalThis.setTimeout = (callback, delay, ...args) => {
      if (delay !== 0) return originalSetTimeout(callback, delay, ...args)
      const item = {
        g3Controlled: true,
        cancelled: false,
        fired: false,
        unref() { return this },
        ref() { return this },
        invoke(late = false) {
          if (this.fired && !late) return
          this.fired = true
          timerStats.callbackRuns += 1
          if (late) timerStats.lateCallbackRuns += 1
          return callback(...args)
        },
      }
      timerQueue.push(item)
      timerStats.scheduled += 1
      return item
    }
    globalThis.clearTimeout = (item) => {
      if (item !== null && typeof item === 'object' && item.g3Controlled === true) {
        if (!item.cancelled) timerStats.cleared += 1
        item.cancelled = true
        return
      }
      return originalClearTimeout(item)
    }
    fsProbe.install()
    probesInstalled = true
    originalRename = fs.renameSync
    fs.renameSync = (...args) => {
      for (const [name, fixture] of [['cleanup', cleanupFixture], ['error', errorFixture]]) {
        if (args.slice(0, 2).some((value) => pathUnder(probePath(value), fixture.root))) renameCounts[name] += 1
      }
      return originalRename(...args)
    }
    originalReaddir = fs.readdirSync
    fs.readdirSync = (target, ...args) => {
      if (errorReaddir && normalizeProbePath(target) === normalizeProbePath(errorLogDir)) throw new Error('g3-forced-prune-error')
      return originalReaddir(target, ...args)
    }
    originalReadStream = fs.createReadStream
    fs.createReadStream = (target, ...args) => {
      const stream = originalReadStream(target, ...args)
      if (pruneHold !== undefined && normalizeProbePath(target) === normalizeProbePath(cleanupLogPath)) {
        const hold = pruneHold
        pruneHold = undefined
        const originalRead = stream._read
        stream._read = (size) => {
          stream._read = originalRead
          hold.ready.resolve()
          void hold.release.promise.then(() => { if (!stream.destroyed) originalRead.call(stream, size) })
        }
      }
      return stream
    }
    syncBuiltinESMExports()
    const cleanupSettingsModule = await import('../../lib/settings.js')
    const hmrSettingsModule = await import('../../lib/settings.js?g3-cleanup-hmr')
    const hmrRunningSettingsModule = await import('../../lib/settings.js?g3-cleanup-hmr-running')
    const corePluginModule = await import('../../index.js')
    const coreCleanups = []
    const coreApply = (root) => {
      const ctx = {
        root,
        systemPrompt: { variable: () => () => {} },
        get: (name) => {
          if (name === 'profileContext') return cleanupFixture.webProfileContext
          if (name === 'dshHomePath') return () => cleanupFixture.root
          return undefined
        },
        effect: (fn) => { const cleanup = fn(); coreCleanups.push(cleanup); return cleanup },
        on: () => () => {},
      }
      corePluginModule.apply(ctx, { gateWords: syncGateWords })
    }
    const openCleanupRun = async (fixture, rootIdentity, settingsModule = cleanupSettingsModule, withReady = true, rootEffectMode) => {
      const editor = makeEditor({ ...syncValues, gateWords: syncGateWords }, fixture.webPatch, { profileContext: fixture.webProfileContext })
      const ready = createCleanupAppReady()
      const run = await start(editor, { appReady: withReady ? ready.service : undefined, rootIdentity, settingsModule, rootEffectMode, caseId: fixture === cleanupFixture ? 'prune-shared' : 'prune-error' })
      const opened = { run, ready, fixture, closed: false }
      activeRuns.add(opened)
      observedRuns.push(opened)
      return opened
    }
    closeCleanupRun = async (opened) => {
      if (opened === undefined || opened.closed) return
      opened.closed = true
      try { await opened.run.disposeRoot() } catch (error) { cleanupErrors.push(error) }
      try {
        if (typeof opened.run.lifecycle?.cleanup === 'function') await opened.run.lifecycle.cleanup()
      } catch (error) { cleanupErrors.push(error) }
      try {
        if (opened.run.server !== undefined) await new Promise((resolve) => opened.run.server.close(resolve))
      } catch (error) { cleanupErrors.push(error) }
      activeRuns.delete(opened)
    }
    const sharedRoot = {}
    const sharedRuns = []
    sharedRuns.push(await openCleanupRun(cleanupFixture, sharedRoot))
    for (let index = 0; index < 5; index += 1) sharedRuns.push(await openCleanupRun(cleanupFixture, sharedRoot))
    check('G3 就绪前零裁剪timer与零隔离目录I/O', timerStats.scheduled === 0 && fsProbe.count('cleanup-diagnostic') === 0 && renameCounts.cleanup === 0)
    sharedRuns[0].ready.signalPrune()
    sharedRuns[0].ready.signalPrune()
    const sharedTimer = nextPendingTimer()
    check('G3 同root六次settings owner只安排一次0ms清理', timerStats.scheduled === 1 && sharedTimer !== undefined)
    const coreScheduleBefore = timerStats.scheduled
    const coreRenameBefore = renameCounts.cleanup
    for (let index = 0; index < 5; index += 1) coreApply(sharedRoot)
    check('G3 五次真实core apply不新增清理调度或实际清理', timerStats.scheduled === coreScheduleBefore && renameCounts.cleanup === coreRenameBefore)
    for (const cleanup of coreCleanups) if (typeof cleanup === 'function') cleanup()
    const hmrPendingScheduleBefore = timerStats.scheduled
    const hmrPendingRun = await openCleanupRun(cleanupFixture, sharedRoot, hmrSettingsModule)
    check('G3 pending共享owner期间HMR不重复调度', timerStats.scheduled === hmrPendingScheduleBefore && nextPendingTimer() === sharedTimer)
    const clearBeforeOldOwnerDispose = timerStats.cleared
    await sharedRuns[0].run.disposeRoot()
    check('G3 重叠owner先卸旧不取消仍存活的共享timer', timerStats.cleared === clearBeforeOldOwnerDispose && sharedTimer.cancelled === false)
    const cleanupAccess = []
    fsProbe.capture(cleanupAccess, () => fireTimer(sharedTimer))
    const sharedRecordAtRun = cleanupRecordOf(sharedRoot, cleanupFixture)
    const hmrRunningRun = await openCleanupRun(cleanupFixture, sharedRoot, hmrRunningSettingsModule)
    check('G3 running共享owner期间HMR不重复调度', sharedRecordAtRun?.status === 'running' && timerStats.scheduled === hmrPendingScheduleBefore && nextPendingTimer() === undefined)
    const sharedBarrier = await waitForCleanupRecord(sharedRoot, cleanupFixture)
    const sharedFsAfterCleanup = fsProbe.count('cleanup')
    const outside = cleanupAccess.filter(({ tier }) => tier === 'outside')
    const fixtureAccess = cleanupAccess.filter(({ tier }) => tier === 'fixture')
    const pruneAccess = { done: sharedBarrier.done, renames: renameCounts.cleanup, fixtureCalls: fixtureAccess.length, readsLog: fixtureAccess.some(({ method }) => method === 'createReadStream'), writesTemp: fixtureAccess.some(({ method }) => method === 'createWriteStream'), outside }
    check('G3 同root只清理一次且采样窗无未登记 I/O', sharedBarrier.done && renameCounts.cleanup === 1 && sharedFsAfterCleanup > 0 && pruneAccess.readsLog && pruneAccess.writesTemp && outside.length === 0, '完成、改名一次、观察到输入/输出流、无范围外访问', pruneAccess)
    console.log('G3_PRUNE_IO=' + JSON.stringify(pruneAccess))
    await closeCleanupRun(hmrRunningRun)
    await closeCleanupRun(hmrPendingRun)
    for (const opened of sharedRuns) await closeCleanupRun(opened)
    check('G3 未commit fake appReady隔离账本', sharedRuns.every((opened, index) => opened.ready.state.commits === 0 && opened.ready.state.listeners.length === (index === 0 ? 2 : 1)) && hmrPendingRun.ready.state.commits === 0 && hmrRunningRun.ready.state.commits === 0)
    const hmrScheduleBefore = timerStats.scheduled
    const hmrRun = await openCleanupRun(cleanupFixture, sharedRoot, hmrSettingsModule)
    check('G3 完成后同root模块HMR不再重复调度', timerStats.scheduled === hmrScheduleBefore && nextPendingTimer() === undefined)
    await closeCleanupRun(hmrRun)
    writeFileSync(cleanupLogPath, expiredRow, 'utf8')
    const newRoot = {}
    const newRootRun = await openCleanupRun(cleanupFixture, newRoot)
    newRootRun.ready.signalPrune()
    const newRootTimer = nextPendingTimer()
    check('G3 新root允许新一轮调度', timerStats.scheduled === hmrScheduleBefore + 1 && newRootTimer !== undefined)
    const renameBeforeInFlightDispose = renameCounts.cleanup
    if (newRootTimer !== undefined) {
      const hold = { ready: Promise.withResolvers(), release: Promise.withResolvers() }
      pruneHold = hold
      try {
        fireTimer(newRootTimer)
        const record = cleanupRecordOf(newRoot, cleanupFixture)
        const firstDispose = newRootRun.run.disposeRoot()
        const secondDispose = newRootRun.run.disposeRoot()
        check('G3 在途清理卸载幂等并共享等待Promise', firstDispose === secondDispose)
        let snapshot
        const disposed = firstDispose.then(() => {
          snapshot = { status: record?.status, renames: renameCounts.cleanup - renameBeforeInFlightDispose, expiredRemoved: !readFileSync(cleanupLogPath, 'utf8').includes('2000-01-01') }
        })
        disposed.catch(() => {})
        await withinFixtureDeadline(hold.ready.promise, 'prune read')
        const paused = { status: record?.status, disposed: snapshot !== undefined }
        const expectedPaused = { status: 'running', disposed: false }
        check('G3 实际文件流暂停时 dispose 待定', isDeepStrictEqual(paused, expectedPaused), expectedPaused, paused)
        hold.release.resolve()
        await withinFixtureDeadline(disposed, 'prune dispose')
        const expected = { status: 'done', renames: 1, expiredRemoved: true }
        check('G3 dispose 兑现快照已完成真实重写', isDeepStrictEqual(snapshot, expected), expected, snapshot)
        console.log('G3_PRUNE_DISPOSE=' + JSON.stringify({ paused, snapshot }))
      } finally {
        pruneHold = undefined
        hold.release.resolve()
        await waitForCleanupRecord(newRoot, cleanupFixture)
      }
    }
    await closeCleanupRun(newRootRun)
    writeFileSync(cleanupLogPath, expiredRow, 'utf8')
    const cancelRoot = {}
    const preReady = await openCleanupRun(cleanupFixture, cancelRoot)
    const beforeLateReadySchedule = timerStats.scheduled
    const beforeLateReadyFs = fsProbe.count('cleanup-diagnostic')
    await closeCleanupRun(preReady)
    const cancelRun = await openCleanupRun(cleanupFixture, cancelRoot)
    preReady.ready.signalPrune()
    check('G3 最后owner就绪前卸载注销订阅，迟到回调不能调度或触盘', preReady.ready.state.cancels === 2 && timerStats.scheduled === beforeLateReadySchedule && fsProbe.count('cleanup-diagnostic') === beforeLateReadyFs)
    cancelRun.ready.signalPrune()
    const cancelTimer = nextPendingTimer()
    const renameBeforeCancel = renameCounts.cleanup
    await cancelRun.run.disposeRoot()
    check('G3 所有owner在timer前卸载则取消且零实际清理', cancelTimer !== undefined && timerStats.cleared >= 1 && renameCounts.cleanup === renameBeforeCancel)
    const reOwnerScheduleBefore = timerStats.scheduled
    const reOwnerRun = await openCleanupRun(cleanupFixture, cancelRoot)
    reOwnerRun.ready.signalPrune()
    const reOwnerTimer = nextPendingTimer()
    check('G3 取消后同root新owner可重新安排新timer', reOwnerTimer !== undefined && reOwnerTimer !== cancelTimer && timerStats.scheduled === reOwnerScheduleBefore + 1)
    const fsBeforeLateCancel = fsProbe.count('cleanup')
    if (cancelTimer !== undefined) fireTimer(cancelTimer, true)
    check('G3 旧callback在新记录存在时仍无效', timerStats.lateCallbackRuns >= 1 && fsProbe.count('cleanup') === fsBeforeLateCancel && renameCounts.cleanup === renameBeforeCancel)
    if (reOwnerTimer !== undefined) {
      fireTimer(reOwnerTimer)
      const reOwnerBarrier = await waitForCleanupRecord(cancelRoot, cleanupFixture)
      check('G3 新owner重新安排后仅实际清理一次', reOwnerBarrier.done && renameCounts.cleanup === renameBeforeCancel + 1 && !readFileSync(cleanupLogPath, 'utf8').includes('2000-01-01'))
    }
    await closeCleanupRun(cancelRun)
    await closeCleanupRun(reOwnerRun)
    const noRootReady = createCleanupAppReady()
    const noRootEditor = makeEditor({ ...syncValues, gateWords: syncGateWords })
    const noRootScheduleBefore = timerStats.scheduled
    const noRootRun = await start(noRootEditor, { appReady: noRootReady.service, rootIdentity: {}, settingsModule: cleanupSettingsModule })
    check('G3 无H根不调度且只给可观测跳过告警', timerStats.scheduled === noRootScheduleBefore && warningLines.some((line) => line.includes('diagnostic log prune skipped: no-host-root')))
    const noRootOpened = { run: noRootRun, ready: noRootReady, closed: false }
    activeRuns.add(noRootOpened)
    observedRuns.push(noRootOpened)
    await closeCleanupRun(noRootOpened)
    const noEffectWarning = 'diagnostic log prune skipped: root dispose effect unavailable'
    const countWarningsSince = (from, text) => warningLines.slice(from).filter((line) => line.includes(text)).length
    const missingEffectRoot = {}
    const beforeMissingEffect = warningLines.length
    const beforeEffectFixtureSchedule = timerStats.scheduled
    const missingEffectRun = await openCleanupRun(cleanupFixture, missingEffectRoot, cleanupSettingsModule, true, 'missing')
    check('B7-21 合法根缺 effect 时仅告警一次，不注册或调度清理',
      countWarningsSince(beforeMissingEffect, noEffectWarning) === 1 && cleanupRecordOf(missingEffectRoot, cleanupFixture) === undefined
      && missingEffectRun.ready.state.listeners.length === 0 && timerStats.scheduled === beforeEffectFixtureSchedule)
    await closeCleanupRun(missingEffectRun)
    const voidEffectRoot = {}
    const beforeVoidEffect = warningLines.length
    const voidEffectRun = await openCleanupRun(cleanupFixture, voidEffectRoot, cleanupSettingsModule, true, 'returns-undefined')
    voidEffectRun.ready.signalPrune()
    check('B7-21 同步进入 effect 但返回 undefined 不误报，清理仍按 appReady 调度',
      countWarningsSince(beforeVoidEffect, noEffectWarning) === 0 && cleanupRecordOf(voidEffectRoot, cleanupFixture)?.status === 'scheduled'
      && voidEffectRun.ready.state.listeners.length === 2 && timerStats.scheduled === beforeEffectFixtureSchedule + 1)
    await closeCleanupRun(voidEffectRun)
    for (const [label, loaderBuiltins] of [['null', null], ['undefined', undefined]]) {
      const beforeCarrier = warningLines.length
      const carrier = await start(makeEditor(), { mount: true, loaderBuiltins, allowApplyError: true, settingsModule: cleanupSettingsModule })
      check('B7-26 builtins ' + label + ' 降级告警一次且进入后续注入',
        carrier.applyError === undefined && countWarningsSince(beforeCarrier, 'Loader Group，Client carrier 未挂载') === 1
        && isDeepStrictEqual(carrier.proxy.injectRequests.map(({ deps, outcome }) => [deps[0], outcome]),
          [['loader', 'callback'], ['settings', 'callback'], ['configEditor', 'callback']]))
      await closeCleanupRun({ run: carrier, closed: false })
    }
    errorReaddir = true
    const errorRoot = {}
    const beforeFallbackSchedule = timerStats.scheduled
    const errorRun = await openCleanupRun(errorFixture, errorRoot, cleanupSettingsModule, false)
    const errorTimer = nextPendingTimer()
    check('G3 没有appReady时兼容原0ms调度', errorTimer !== undefined && timerStats.scheduled === beforeFallbackSchedule + 1)
    if (errorTimer !== undefined) fireTimer(errorTimer)
    const errorBarrier = await waitForCleanupRecord(errorRoot, errorFixture)
    check('G3 清理错误只warn且清理链可继续', errorTimer !== undefined && errorBarrier.done && warningLines.some((line) => line.includes('diagnostic log prune failed') && line.includes('g3-forced-prune-error')) && renameCounts.error === 0)
    check('B7-23 清理失败仍完成，记录不含无人读取的 error 字段',
      errorBarrier.done && !Object.hasOwn(errorBarrier.record, 'error'))
    errorReaddir = false
    await closeCleanupRun(errorRun)
    check('G3 全部fake appReady保持未commit且无root清理错误', observedRuns.every((opened) => opened.ready.state.commits === 0) && cleanupErrors.length === 0)
    console.log('MARKER G3 cleanup lifecycle ' + JSON.stringify({ scheduled: timerStats.scheduled, cleared: timerStats.cleared, callbackRuns: timerStats.callbackRuns, lateCallbackRuns: timerStats.lateCallbackRuns, renameCounts, fixtureFs: { cleanup: fsProbe.count('cleanup'), error: fsProbe.count('error') }, appReadyCommits: observedRuns.map((opened) => opened.ready.state.commits), cleanupErrors: cleanupErrors.length }))
  } catch (error) {
    checkUnexpected('G3 独立清理生命周期夹具', error)
  } finally {
    for (const opened of [...activeRuns]) {
      try { await closeCleanupRun(opened) } catch {}
    }
    if (originalReaddir !== undefined) fs.readdirSync = originalReaddir
    if (originalRename !== undefined) fs.renameSync = originalRename
    if (originalReadStream !== undefined) fs.createReadStream = originalReadStream
    if (originalReaddir !== undefined || originalRename !== undefined || originalReadStream !== undefined) syncBuiltinESMExports()
    if (probesInstalled) fsProbe.restore()
    globalThis.setTimeout = originalSetTimeout
    globalThis.clearTimeout = originalClearTimeout
    console.warn = originalWarn
    rmSync(cleanupFixture.root, { recursive: true, force: true })
    rmSync(errorFixture.root, { recursive: true, force: true })
  }
}

// ── G5-R7：appReady 分支后置扫描（apply 期零 Worker 构造、commit 后宏任务才起扫、dispose 两条拦截路径）──
{
  const workerThreads = createRequire(import.meta.url)('node:worker_threads')
  const originalWorker = workerThreads.Worker
  const constructionLog = []
  const cleanupErrors = []
  // 计数型 Worker stub：只记录构造次数，并按 usage-ledger Worker 协议回一条终态再 exit，使后台 done 可收敛、root 清理不悬挂。
  class CountingWorker {
    constructor(url, workerOptions) {
      const data = workerOptions !== null && typeof workerOptions === 'object' && workerOptions.workerData !== null && typeof workerOptions.workerData === 'object' ? workerOptions.workerData : {}
      this.workerDataSnapshot = data
      this.threadId = 9100 + constructionLog.length + 1
      this.listeners = new Map()
      this.postedMessages = []
      constructionLog.push({ url: String(url), id: data.id, threadId: this.threadId, hostDataRoot: data.pathContext?.hostDataRoot })
      setImmediate(() => this.emitStubTerminal())
    }
    on(event, listener) {
      const bucket = this.listeners.get(event)
      if (bucket === undefined) this.listeners.set(event, [listener])
      else bucket.push(listener)
      return this
    }
    postMessage(message) { this.postedMessages.push(message) }
    dispatchStubEvent(event, payload) {
      for (const listener of this.listeners.get(event) || []) listener(payload)
    }
    emitStubTerminal() {
      const data = this.workerDataSnapshot
      const version = data.version === undefined ? 1 : data.version
      this.dispatchStubEvent('message', { version, id: data.id, type: 'ready', threadId: this.threadId })
      const cancelled = this.postedMessages.some((message) => message !== null && typeof message === 'object' && message.type === 'cancel')
      if (!cancelled) this.dispatchStubEvent('message', { version, id: data.id, type: 'running', threadId: this.threadId })
      this.dispatchStubEvent('message', { version, id: data.id, type: 'result', threadId: this.threadId, result: { id: data.id, version, status: cancelled ? 'cancelled' : 'up-to-date', reason: cancelled ? 'cancel-requested' : 'stub-up-to-date' } })
      this.dispatchStubEvent('exit', 0)
    }
  }
  // 假 appReady 服务：onReady 收集 listener 并返回取消函数（保留已注册 listener 以便验证 closed 闸门）；commit 同步遍历已收集 listener。
  const createFakeAppReady = () => {
    const state = { listeners: [], cancels: 0, commits: 0 }
    const service = {
      onReady(listener) {
        state.listeners.push(listener)
        return () => { state.cancels += 1 }
      },
      commit() {
        state.commits += 1
        for (const listener of [...state.listeners]) listener()
      },
    }
    return { service, state, listenerCount: () => state.listeners.length }
  }
  const nextImmediate = () => new Promise((resolve) => setImmediate(resolve))
  const openReadyRun = async (fixture) => {
    const editor = makeEditor({ ...syncValues, gateWords: syncGateWords }, fixture.webPatch, { profileContext: fixture.webProfileContext })
    const ready = createFakeAppReady()
    const run = await start(editor, { mount: true, appReady: ready.service })
    return { run, ready }
  }
  const closeReadyRun = async (run, fixture) => {
    try { await run.disposeRoot() } catch (error) { cleanupErrors.push(error) }
    if (typeof run.lifecycle?.cleanup === 'function') await run.lifecycle.cleanup()
    await new Promise((resolve) => run.server.close(resolve))
    rmSync(fixture.root, { recursive: true, force: true })
  }
  const readyFixture = makeSyncFixture()
  let constructedAfterStart = -1
  let listenerCountAfterStart = -1
  let constructedAfterCommitStack = -1
  let constructedAfterImmediate = -1
  let clearImmediatePathConstructed = -1
  let disposeFirstPathConstructed = -1
  try {
    workerThreads.Worker = CountingWorker
    syncBuiltinESMExports()
    const savedRawHome = process.env.DSH_HOME
    try {
      process.env.DSH_HOME = '~/.dsh'
      const opened = await openReadyRun(readyFixture)
      try {
        constructedAfterStart = constructionLog.length
        listenerCountAfterStart = opened.ready.listenerCount()
        check('G5-R7 appReady启动后Worker构造数为0', constructedAfterStart === 0)
        check('G5-R7 appReady等待诊断裁剪和账本各一个listener', listenerCountAfterStart === 2)
        opened.ready.service.commit()
        constructedAfterCommitStack = constructionLog.length
        check('G5-R7 commit同一同步栈内Worker构造数仍为0', constructedAfterCommitStack === 0)
        await nextImmediate()
        constructedAfterImmediate = constructionLog.length
        check('G5-R7 commit后一拍setImmediate Worker构造数为1', constructedAfterImmediate === 1)
        check('G5-R7 Worker 快照只含宿主已解析的夹具数据根', constructionLog[0]?.hostDataRoot === readyFixture.root)
        // 再让一拍，等 stub 的 ready/running/result/exit 协议终态收敛，使 dispose 走正常退出而非取消协议。
        await nextImmediate()
      } finally {
        await closeReadyRun(opened.run, readyFixture)
      }
    } finally {
      if (savedRawHome === undefined) delete process.env.DSH_HOME
      else process.env.DSH_HOME = savedRawHome
    }
    // clearImmediate 路径：commit 已排好待起扫宏任务后同栈 dispose，待起扫任务被清掉，构造数不增。
    const clearImmediateFixture = makeSyncFixture()
    const clearImmediateOpened = await openReadyRun(clearImmediateFixture)
    try {
      clearImmediateOpened.ready.service.commit()
      const constructedBeforeDispose = constructionLog.length
      await closeReadyRun(clearImmediateOpened.run, clearImmediateFixture)
      await nextImmediate()
      clearImmediatePathConstructed = constructionLog.length
      check('G5-R7 commit后同栈dispose经clearImmediate使Worker构造数不增', clearImmediatePathConstructed === constructedBeforeDispose)
    } finally {
      rmSync(clearImmediateFixture.root, { recursive: true, force: true })
    }
    // closed 闸门：commit 之前 dispose，之后的 commit 回调不再起扫，构造数不增。
    const disposeFirstFixture = makeSyncFixture()
    const disposeFirstOpened = await openReadyRun(disposeFirstFixture)
    try {
      await closeReadyRun(disposeFirstOpened.run, disposeFirstFixture)
      const constructedBeforeCommit = constructionLog.length
      disposeFirstOpened.ready.service.commit()
      await nextImmediate()
      disposeFirstPathConstructed = constructionLog.length
      check('G5-R7 commit前dispose则commit后Worker构造数不增', disposeFirstPathConstructed === constructedBeforeCommit)
    } finally {
      rmSync(disposeFirstFixture.root, { recursive: true, force: true })
    }
    check('G5-R7 appReady用例root清理无错误', cleanupErrors.length === 0)
  } finally {
    workerThreads.Worker = originalWorker
    syncBuiltinESMExports()
    rmSync(readyFixture.root, { recursive: true, force: true })
  }
  console.log('MARKER G5-R7 appReady后置扫描 ' + JSON.stringify({ constructedAfterStart, listenerCountAfterStart, constructedAfterCommitStack, constructedAfterImmediate, clearImmediatePathConstructed, disposeFirstPathConstructed, cleanupErrors: cleanupErrors.length, checks: ['G5-R7 appReady启动后Worker构造数为0', 'G5-R7 appReady等待诊断裁剪和账本各一个listener', 'G5-R7 commit同一同步栈内Worker构造数仍为0', 'G5-R7 commit后一拍setImmediate Worker构造数为1', 'G5-R7 commit后同栈dispose经clearImmediate使Worker构造数不增', 'G5-R7 commit前dispose则commit后Worker构造数不增'] }))
}

restoreEnvironment(testEnvironment)
for (const key of settingsEnvKeys) {
  const value = originalBootstrapEnv[key]
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}
check('ENV DSH_HOME/DSH_PROFILE/USERPROFILE/HOME 精确恢复原先不存在/原值状态', TEST_ENV_KEYS.every((key) => process.env[key] === testEnvironment[key]))
settingsBootstrapFixture.cleanup()
output.summary(pass, fail, { human })
process.exit(fail === 0 ? 0 : 1)
