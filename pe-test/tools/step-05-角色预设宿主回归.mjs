// step-05-角色预设宿主回归.mjs
// 角色预设宿主契约：真实安装宿主包 + 内嵌 Loader 夹具（照 step-04-context-gate宿主回归 手法）。
// 只验证机械契约（roster / assertProvider / header.agentPreset / 工具面 / persona 渲染 / 旧值回落）；
// 真实 provider、模型行为、GUI 显示与生产 profile 一律 HUMAN/NOT-RUN，不由本脚本证明。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { symlinkSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createIsolatedEnv, makeFixtureDir } from '../_shared/workspace-paths.mjs'
import { createOutput } from '../_shared/test-output.mjs'
import { createPathContext } from '../../lib/path-policy.js'
import { createHostPort } from '../../lib/host/port.js'
import { registerHostDeps } from '../_shared/host-deps.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { host: true })



const HERE = dirname(fileURLToPath(import.meta.url))
const THIS_FILE = fileURLToPath(import.meta.url)
const ROOT = resolve(HERE, '..', '..')
const PLUGIN_PATH = join(ROOT, 'index.js')
const PRESET_DIR = join(ROOT, 'assets', 'presets', 'extra-plan')
const INSTALL_ROOT_RAW = typeof process.env.DSH_INSTALL_ROOT === 'string' && process.env.DSH_INSTALL_ROOT.trim() !== '' ? process.env.DSH_INSTALL_ROOT.trim() : null
const roleFixture = makeFixtureDir({ label: 'role-preset' })
const BATCH_DIR = roleFixture.root
const HOME_DIR = join(BATCH_DIR, 'home')
const SESSION_ROOT = join(BATCH_DIR, 'sessions')
const WORKSPACE = join(BATCH_DIR, 'workspace')
for (const dir of [HOME_DIR, SESSION_ROOT, WORKSPACE, join(BATCH_DIR, 'temp'), join(HOME_DIR, 'skills')]) mkdirSync(dir, { recursive: true })
writeFileSync(join(WORKSPACE, 'AGENTS.md'), '# role preset fixture\nfixture baseline instructions\n', 'utf8')
const ROLE_ENV_KEYS = Object.freeze(['DSH_HOME', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CACHE_HOME', 'DSH_EXTRA_PLAN_CAPTURE_DIR', 'DSH_EXTRA_PLAN_REPORT_DIR', 'TEMP', 'TMP', 'TMPDIR', 'DSH_PROFILE', 'DSH_EXTRA_PLAN_CONFIG_PATH'])
const previousEnv = Object.fromEntries(ROLE_ENV_KEYS.map((key) => [key, process.env[key]]))
const roleIsolatedEnv = createIsolatedEnv({ fixture: roleFixture, extra: { DSH_PROFILE: 'role-preset', DSH_EXTRA_PLAN_CONFIG_PATH: undefined } })
for (const key of ROLE_ENV_KEYS) {
  const value = roleIsolatedEnv[key]
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}
const INSTALL_ROOT = INSTALL_ROOT_RAW === null ? null : createPathContext({ hostDataRoot: INSTALL_ROOT_RAW }).hostDataRoot
const INSTALL_ANCHOR = INSTALL_ROOT === null ? null : join(INSTALL_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
await registerHostDeps()
// 角色/主 definition 里的插件行写的是包名（生产由 profile 安装解析）。夹具用进程级解析钩子把
// 本仓插件名映射到源码，等价于生产安装后的 'dsh-extra-plan' 解析，不改宿主也不写仓库。
const moduleHooks = await import('node:module')
if (typeof moduleHooks.registerHooks === 'function') {
  const PLUGIN_ENTRY = pathToFileURL(PLUGIN_PATH).href
  moduleHooks.registerHooks({ resolve(specifier, context, nextResolve) {
    if (specifier === 'dsh-extra-plan') return { url: PLUGIN_ENTRY, shortCircuit: true }
    return nextResolve(specifier, context)
  } })
}
const { Context } = await import('@deepseek-ai/cordis')
const { assembleContextFor } = await import('@deepseek-ai/dsh-agent')
const { default: Loader, Group } = await import('@deepseek-ai/cordis-plugin-loader')
const { default: AgentPresetAdapter } = await import('@deepseek-ai/dsh-agent-preset')
const { ToolStep } = await import('@deepseek-ai/dsh-tools/pipeline')
const { parsePresetYaml } = await import('../../lib/preset-settings.js')

let pass = 0
let fail = 0
let incomplete = 0
let firstFailure = null
const output = createOutput({ argv: process.argv.slice(2) })
// callLine 只跳过本脚本的输出助手帧，返回真实断言调用点所在行。
const CALL_LINE_SKIP = new Set(['callLine', 'check', 'incompleteCheck'])
const SELF_FILE_COMPARE = process.platform === 'win32' ? resolve(THIS_FILE).toLowerCase() : resolve(THIS_FILE)
function callLine() {
  const stack = String(new Error().stack || '').split('\n')
  for (const raw of stack) {
    const line = raw.trim()
    if (!line.startsWith('at ')) continue
    let fnName = ''
    let url = ''
    let lineNumber = ''
    const named = /^at\s+(?:async\s+)?(.+?)\s+\((file:\/\/.+):(\d+):(\d+)\)$/.exec(line)
    if (named !== null) {
      fnName = named[1]
      url = named[2]
      lineNumber = named[3]
    } else {
      const bare = /^at\s+(?:async\s+)?(file:\/\/.+):(\d+):(\d+)$/.exec(line)
      if (bare === null) continue
      url = bare[1]
      lineNumber = bare[2]
    }
    if (CALL_LINE_SKIP.has(fnName.replace(/^async\s+/, ''))) continue
    let framePath
    try { framePath = resolve(fileURLToPath(url)) } catch { continue }
    const comparable = process.platform === 'win32' ? framePath.toLowerCase() : framePath
    if (comparable === SELF_FILE_COMPARE) return Number(lineNumber)
  }
  return 0
}
function check(label, condition, detail = '') {
  if (condition) {
    pass += 1
    // compact 静默；verbose 只输出成功断言名；full 恢复期望/实际证据。
    output.assertion(true, label, true, detail === '' ? true : detail)
    return true
  }
  fail += 1
  const line = callLine()
  if (firstFailure === null) firstFailure = { label, line }
  // 失败始终完整可见（共享合同写 stderr），标签保留准确 @line 与诊断。
  output.assertion(false, label + '  @line ' + String(line), true, detail === '' ? false : detail)
  return false
}
function incompleteCheck(label, detail) {
  incomplete += 1
  const line = callLine()
  if (firstFailure === null) firstFailure = { label, line }
  // INCOMPLETE 不是断言成功，任何模式都不压缩。
  output.emit('INCOMPLETE  ' + label + '  @line ' + String(line) + '：' + detail)
}
function namesOf(schemas) {
  return Array.isArray(schemas) ? schemas.map((schema) => (schema !== null && typeof schema === 'object' && typeof schema.name === 'string') ? schema.name : String(schema)) : []
}
function sectionTexts(assembly) {
  return Array.isArray(assembly.sections) ? assembly.sections.map((section) => typeof section.text === 'string' ? section.text : '').join('\n') : ''
}
function signatureSummary(signature) {
  if (typeof signature !== 'string') return null
  return { length: signature.length, sha256: createHash('sha256').update(signature, 'utf8').digest('hex') }
}
// 失败定位：首差索引 + 以首差为中心、前后各至多 radius 个字符的有限窗口（不输出两份完整 JSON）。
function firstDiffWindow(initialSignature, finalSignature, radius = 80) {
  const left = typeof initialSignature === 'string' ? initialSignature : ''
  const right = typeof finalSignature === 'string' ? finalSignature : ''
  if (typeof initialSignature === 'string' && typeof finalSignature === 'string' && left === right) return null
  const limit = Math.min(left.length, right.length)
  let index = 0
  while (index < limit && left.charCodeAt(index) === right.charCodeAt(index)) index += 1
  const windowStart = Math.max(0, index - radius)
  return {
    firstDiffIndex: index,
    initialLength: left.length,
    finalLength: right.length,
    windowStart,
    windowRadius: radius,
    before: left.slice(windowStart, index),
    initialAfter: left.slice(index, Math.min(left.length, index + radius)),
    finalAfter: right.slice(index, Math.min(right.length, index + radius)),
  }
}
function modeEventsDiffSummary(initialEvents, finalEvents) {
  const left = Array.isArray(initialEvents) ? initialEvents : []
  const right = Array.isArray(finalEvents) ? finalEvents : []
  return { initialCount: left.length, finalCount: right.length, signatureDiff: firstDiffWindow(JSON.stringify(left), JSON.stringify(right)) }
}

const { assetDefinitions, assetDefinition, definitionWithProjection, roleDefinitionsWithPresentation, mountPresetSync, readDefinitionGateWords } = await import('../../lib/preset-sync.js')
const { createDefaultSettings, findPluginsRow, SETTINGS_ROW_ID } = await import('../../lib/preset-settings.js')

const EXPECTED_ROSTER = ['extra-plan', 'extra-plan-executor', 'extra-plan-planner', 'extra-plan-reviewer', 'extra-plan-prober']
const EXPECTED_ROSTER_RECORDS = [
  { id: 'extra-plan', order: 100, name: '按需规划模式' },
  { id: 'extra-plan-executor', order: 101, name: '按需规划模式-执行者' },
  { id: 'extra-plan-planner', order: 102, name: '按需规划模式-规划者' },
  { id: 'extra-plan-reviewer', order: 103, name: '按需规划模式-验收者' },
  { id: 'extra-plan-prober', order: 104, name: '按需规划模式-探查者' },
]
const ROLE_PERSONAS = {}
for (const roleId of EXPECTED_ROSTER.slice(1)) {
  const file = join(PRESET_DIR, 'preset-definition-' + roleId + '.generated.yml')
  const definition = parsePresetYaml(readFileSync(file, 'utf8'))
  ROLE_PERSONAS[roleId] = definition.plugins[0].config.prefix
}
const mainDefinition = assetDefinition()
const mainPersonaRow = (mainDefinition.plugins.find((row) => row.id === 'persona') || {})
const mainPersonaPrefix = mainPersonaRow.config !== undefined && typeof mainPersonaRow.config.prefix === 'string' ? mainPersonaRow.config.prefix : ''
const MAIN_PERSONA_SENTINEL = mainPersonaPrefix.slice(0, 24)
output.emit('HOST_INSTALL_ROOT=' + INSTALL_ROOT)
output.emit('BATCH_DIR=' + BATCH_DIR)
output.emit('MAIN_PERSONA_SENTINEL=' + JSON.stringify(MAIN_PERSONA_SENTINEL))

async function runMode(mode, defaultSandboxMode) {
  let root
  const handles = []
  const adapters = []
  const entries = new Map()
  const scenarioKey = mode + '-' + defaultSandboxMode
  const modeHome = join(HOME_DIR, scenarioKey)
  const modeSessionRoot = join(SESSION_ROOT, scenarioKey)
  const modeWorkspace = join(WORKSPACE, scenarioKey)
  const modeTemp = join(BATCH_DIR, 'temp', scenarioKey)
  for (const dir of [modeHome, modeSessionRoot, modeWorkspace, modeTemp, join(modeHome, 'skills')]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(modeWorkspace, 'AGENTS.md'), '# role preset fixture\nfixture baseline instructions\n', 'utf8')
  try {
    root = new Context()
    // AgentPresetRegistry stores the declaring Loader context.baseUrl in its public definition record.
    const loaderRoot = join(BATCH_DIR, 'loader-root-' + scenarioKey)
    const resolutionBase = pathToFileURL(join(loaderRoot, 'fixture-entry.mjs')).href
    root.baseUrl = resolutionBase
    root.provide('dshHomePath', (...parts) => join(modeHome, ...parts.map((part) => String(part))))
    root.provide('profileContext', { home: modeHome, dir: modeHome, patchPath: join(modeHome, 'cordis.patch.yml'), startedBundles: [], installAnchor: INSTALL_ANCHOR })
    mkdirSync(join(loaderRoot, 'node_modules'), { recursive: true })
    try { symlinkSync(ROOT, join(loaderRoot, 'node_modules', 'dsh-extra-plan'), 'junction') } catch { /* 已存在 */ }
    await root.plugin(Loader, { baseUrl: resolutionBase })
    // 正常 DSH 启动也在 Loader 登记官方 Group；否则主预设的三个组不会实例化。
    root.loader.builtins.group = Group
    const rows = [
      // dsh-base 的真实 Host 服务：主预设的 ask-user / compaction / compact 依赖这些提供方。
      { id: 'user-questions', name: '@deepseek-ai/dsh-user-questions' },
      { id: 'commands', name: '@deepseek-ai/dsh-commands' },
      { id: 'goal', name: '@deepseek-ai/dsh-goal' },
      { id: 'token-meter', name: '@deepseek-ai/dsh-token-meter' },
      { id: 'session', name: '@deepseek-ai/dsh-session-store' },
      { id: 'session-data-persisted', name: '@deepseek-ai/dsh-session-data-persisted' },
      { id: 'session-projection', name: '@deepseek-ai/dsh-session-projection' },
      { id: 'session-persistence-jsonl', name: '@deepseek-ai/dsh-session-persistence-jsonl', config: { root: modeSessionRoot, compression: 'zstd' } },
      { id: 'llm', name: '@deepseek-ai/dsh-llm' },
      { id: 'subprocess', name: '@deepseek-ai/dsh-subprocess-local' },
      { id: 'sandbox-policy', name: '@deepseek-ai/dsh-sandbox-policy', config: { mode: defaultSandboxMode, workspaceRoot: modeWorkspace } },
      { id: 'fs-sandbox', name: '@deepseek-ai/dsh-fs-sandbox', config: { cwd: modeWorkspace } },
      { id: 'fs-observation-policy', name: '@deepseek-ai/dsh-fs-observation-policy' },
      { id: 'sandbox', name: '@deepseek-ai/dsh-sandbox' },
      { id: 'ptc-runtime', name: '@deepseek-ai/dsh-ptc-runtime-node' },
      { id: 'working-directory', name: '@deepseek-ai/dsh-working-directory', config: { defaultDirectory: modeWorkspace } },
      { id: 'shell', name: '@deepseek-ai/dsh-shell' },
      { id: 'shell-env', name: '@deepseek-ai/dsh-shell-env', config: { dshHome: modeHome } },
      process.platform === 'win32'
        ? { id: 'pwsh-local', name: '@deepseek-ai/dsh-pwsh-local' }
        : { id: 'bash-local', name: '@deepseek-ai/dsh-bash-local' },
      { id: 'jobs', name: '@deepseek-ai/dsh-jobs' },
      { id: 'jobs-local', name: '@deepseek-ai/dsh-jobs-local' },
      { id: 'skills', name: '@deepseek-ai/dsh-skill' },
      { id: 'skills-filesystem', name: '@deepseek-ai/dsh-skill-filesystem' },
      { id: 'web', name: '@deepseek-ai/dsh-web' },
      { id: 'cordis-host-runner', name: '@deepseek-ai/dsh-cordis-host-runner' },
      { id: 'tools', name: '@deepseek-ai/dsh-tools' },
      // 真实预设主/四角色均挂载 dsh-tool-cordis（agent.cordis.yml L322）；夹具补齐该挂载，
      // 使 cordis 展示工具注册、组8 schemas/get 保留断言有对象可判。
      { id: 'tool-cordis', name: '@deepseek-ai/dsh-tool-cordis' },
      { id: mode === 'native' ? 'tool-registry-native' : 'tool-registry-ptc', name: mode === 'native' ? '@deepseek-ai/dsh-tool-registry-native' : '@deepseek-ai/dsh-tool-registry-ptc' },
      { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: '' } },
      { id: 'agent', name: '@deepseek-ai/dsh-agent' },
      { id: 'agent-loop', name: '@deepseek-ai/dsh-agent-loop' },
      { id: 'subagent', name: '@deepseek-ai/dsh-subagent' },
      { id: 'subagent-spawn', name: '@deepseek-ai/dsh-subagent-spawn-in-process' },
      { id: 'plugin-manager', name: '@deepseek-ai/dsh-plugin-manager' },
      { id: 'agent-preset-registry', name: '@deepseek-ai/dsh-agent-preset-registry', config: { default: 'extra-plan' } },
    ]
    for (const row of rows) await root.loader.create(row)
    await root.loader.await()
    for (const entry of root.loader.entries()) entries.set(entry.options.id, entry)
    output.detail('CORE_SERVICES=' + mode + '=ok')
    const fsResolveOk = root.fs !== undefined && root.fs !== null && typeof root.fs.resolve === "function"
    const fsTarget = fsResolveOk ? await root.fs.resolve(modeWorkspace) : undefined
    check('组0 ' + mode + ' 宿主 fs 提供方公开 resolve 可用', fsResolveOk && fsTarget !== undefined && fsTarget !== null && typeof fsTarget.targetKey === "string" && typeof root.fs.processPath(fsTarget) === "string")

    // ptc 的 root registry 只暴露 run_code，registry 逐工具面在 ptc 下无证据力；
    // 真实可见面取 tools:sdk 段落文本（必须并上 ToolStep，否则该段落恒为空串）。
    // 0.4 官方 renderer 逐工具发出 tools.<name>: (args: ... 或 tools["exotic-name"]: (args: ... 绑定声明。
    // sdkObserved 仅在 tools:sdk 文本实际存在且解析到至少一个新格式绑定声明时为 true。
    async function sdkFaceOf(agent) {
      const toolStep = ToolStep.capture(root.tools, agent)
      const assembly = await root.systemPrompt.assemble({ ...assembleContextFor(agent), toolStep })
      const sections = assembly !== null && assembly !== undefined && Array.isArray(assembly.sections) ? assembly.sections : []
      const section = sections.find((item) => item.name === 'tools:sdk')
      const text = section !== undefined && typeof section.text === 'string' ? section.text : ''
      const names = [...text.matchAll(/^(?:tools\.([A-Za-z_$][A-Za-z0-9_$]*)|tools\[("(?:[^"\\]|\\.)*")\]): \(args: /gm)]
        .map((match) => match[1] ?? JSON.parse(match[2]))
      const sdkObserved = section !== undefined && typeof section.text === 'string' && text !== '' && names.length > 0
      const declaredNames = namesOf(toolStep.declarations)
      const sectionNames = sections.map((item) => item.name)
      // 观测字段沿用既有名称；语义为 0.4 新格式绑定声明存在，由 sdkObserved 的同一解析结果驱动。
      const toolArgsMapPresent = sdkObserved
      return { assembly, names, sdkObserved, declaredNames, sectionNames, toolArgsMapPresent }
    }
    // 观测对象：native 保留 ToolStep/assembly.tools admission 口径并 observed=true；
    // PTC 仅当 sdkObserved 才以 SDK 解析键名为可见面，绝不回退 registrations.getAll，也不把空数组当负向证明。
    // 每角色只装配一次：按 agent 缓存观测对象，后续检查复用同一对象。
    const toolFaceCache = new WeakMap()
    async function reachableToolNames(agent) {
      if (toolFaceCache.has(agent)) return toolFaceCache.get(agent)
      let observation
      try {
        const face = await sdkFaceOf(agent)
        const faceExtras = { declaredNames: face.declaredNames, sectionNames: face.sectionNames, toolArgsMapPresent: face.toolArgsMapPresent }
        if (mode === 'native') {
          observation = { names: namesOf(face.assembly.tools), observed: true, assembly: face.assembly, error: null, ...faceExtras }
        } else if (face.sdkObserved) {
          observation = { names: face.names, observed: true, assembly: face.assembly, error: null, ...faceExtras }
        } else {
          observation = { names: [], observed: false, assembly: face.assembly, error: 'PTC SDK 工具面未观测：tools:sdk 段缺失、新格式 SDK 绑定声明缺失或解析到 0 个键', ...faceExtras }
        }
      } catch (error) {
        observation = { names: [], observed: false, assembly: null, error: error instanceof Error ? error.stack || error.message : String(error), declaredNames: [], sectionNames: [], toolArgsMapPresent: false }
      }
      toolFaceCache.set(agent, observation)
      return observation
    }

    const sourceDefinitions = assetDefinitions()
    const mainDefinition = definitionWithProjection({ toolPresentationMode: mode })
    const definitions = [mainDefinition, ...roleDefinitionsWithPresentation(mainDefinition)]
    const projectedRecords = definitions.map((item) => ({ id: item.id, order: item.order, name: item.name }))
    check('组1 ' + mode + ' source definition 的主名/四角色 ID-order 保持冻结', JSON.stringify(sourceDefinitions.map((item) => ({ id: item.id, order: item.order, name: item.name }))) === JSON.stringify(EXPECTED_ROSTER_RECORDS))
    check('组1 ' + mode + ' 内存投影不改主/角色 ID-name-order', JSON.stringify(projectedRecords) === JSON.stringify(EXPECTED_ROSTER_RECORDS), JSON.stringify(projectedRecords))
    check('组1 ' + mode + ' 主 definition 顶层行数与源一致、角色首两行为 persona/extra-plan', definitions[0].plugins.length === sourceDefinitions[0].plugins.length && definitions.slice(1).every((item) => JSON.stringify(item.plugins.slice(0, 2).map((row) => row.id)) === JSON.stringify(['persona', 'extra-plan'])))
    check('组1 ' + mode + ' 仅内存切换全部 executor 行 id 且无 config', definitions.every((item) => { const ids = item.plugins.filter((row) => row.id === 'tool-executor-native' || row.id === 'tool-executor-ptc'); return ids.length === 1 && ids[0].id === (mode === 'native' ? 'tool-executor-native' : 'tool-executor-ptc') && ids[0].config === undefined }))

    if (scenarioKey === 'native-read-only') {
      const config = { ...createDefaultSettings(), toolPresentationMode: 'native', gateWords: readDefinitionGateWords() }
      const rows = [{ entry: { options: { id: SETTINGS_ROW_ID, name: 'dsh-extra-plan/settings', config } }, inherited: {}, override: {} }]
      const callbacks = new Map()
      const ready = Promise.withResolvers()
      const diagnostics = []
      let registers = 0, releases = 0, writes = 0
      const editor = { configuration: () => rows, async edit(entry, change) {
        writes += 1
        entry.options.config = change(entry.options.config, {})
      } }
      // 夹具宿主作用域：mountPresetSync 只吃 lib/host 的 port，服务一律经 get 解析（configEditor/profileContext
      // 取值），事件订阅与插件登记仍落在真实 cordis Context 上。宿主 ctx.plugin 同步交出 fiber
      // （thenable + dispose），故 plugin 同步返回可释放句柄，等待语义落在句柄 dispose 上。
      const fixtureFibers = []
      const syncScope = {
        get(name) {
          if (name === 'configEditor') return editor
          if (name === 'profileContext') return root.profileContext
          return undefined
        },
        on(event, callback) {
          callbacks.set(event, callback)
          return () => callbacks.delete(event)
        },
        plugin(adapter, definition) {
          registers += 1
          const fiber = root.plugin(adapter, definition)
          fixtureFibers.push(Promise.resolve(fiber))
          // 五份都交给宿主登记后，就绪仍以宿主 fiber 装载完成为准。
          if (fixtureFibers.length === EXPECTED_ROSTER.length) {
            void Promise.all(fixtureFibers).then(() => ready.resolve(), (error) => ready.reject(error))
          }
          return { async dispose() { releases += 1; await fiber.dispose() } }
        },
      }
      const stop = mountPresetSync(createHostPort(syncScope), { onAdapterError(diagnostic) {
        diagnostics.push(diagnostic)
        ready.reject(new Error(diagnostic.phase + ': ' + diagnostic.message))
      } })
      adapters.push(stop)
      let timer
      try {
        await Promise.race([ready.promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('sync owner did not register five presets')), 10000) })])
      } finally { clearTimeout(timer) }
      const snapshot = async () => ({
        roster: (await root.agentPresets.list()).map(({ id, broken }) => ({ id, broken })),
        resolved: await Promise.all(EXPECTED_ROSTER.map((id) => root.agentPresets.resolve(id))),
        mode: await Promise.all(EXPECTED_ROSTER.map(async (id) => {
          const plugins = parsePresetYaml((await root.agentPresets.readDocument(id)).content)
          return findPluginsRow(plugins, 'tool-executor-native') !== null && findPluginsRow(plugins, 'tool-executor-ptc') === null
        })),
      })
      const healthy = (state) => JSON.stringify(state.roster.map((row) => row.id)) === JSON.stringify(EXPECTED_ROSTER)
        && state.roster.every((row) => row.broken === undefined)
        && state.resolved.every((row, index) => row.id === EXPECTED_ROSTER[index] && row.broken === undefined) && state.mode.every(Boolean)
      const before = await snapshot()
      check('PRESET_SYNC_REAL_INITIAL five native presets resolve without broken; no startup write', healthy(before) && registers === 5 && releases === 0 && writes === 0, JSON.stringify(before))
      const row = rows[0]
      await editor.edit(row.entry, (current) => ({ ...current, toolPresentationMode: 'ptc' }))
      callbacks.get('internal/update')()
      rows.push({ entry: { options: { id: 'fixture-unrelated', name: 'fixture-unrelated', config: { version: 2 } } } })
      callbacks.get('internal/update')()
      await new Promise((resolve) => setImmediate(resolve))
      const after = await snapshot()
      const detail = { registers: registers - 5, releases, writes, savedMode: row.entry.options.config.toolPresentationMode, diagnostics, ...after }
      check('PRESET_SYNC_REAL_NOTIFY five still resolve without broken, native retained; register=0 dispose=0', healthy(after) && detail.registers === 0 && releases === 0 && writes === 1 && detail.savedMode === 'ptc' && diagnostics.length === 0, JSON.stringify(detail))
      output.detail('PRESET_SYNC_REAL_EVIDENCE=' + JSON.stringify(detail))
    } else {
      for (const definition of definitions) adapters.push(await root.plugin(AgentPresetAdapter, definition))
    }
    const roster = await root.agentPresets.list()
    const rosterIds = roster.map((item) => item.id)
    check('组1 ' + mode + ' roster 含原始 5 个 definition id（无 PTC 副本）', JSON.stringify(rosterIds) === JSON.stringify(EXPECTED_ROSTER), JSON.stringify(rosterIds))
    const rosterRecords = roster.map((item) => ({ id: item.id, order: item.order, name: item.name }))
    check('组1 ' + mode + ' registry.list 实际主名/四角色展示名与 ID/order 精确匹配', JSON.stringify(rosterRecords) === JSON.stringify(EXPECTED_ROSTER_RECORDS), JSON.stringify(rosterRecords))

    await root.loader.create({ id: 'tool-subagent', name: '@deepseek-ai/dsh-tool-subagent', config: { provider: 'spawn', toolName: 'subagent', agentPreset: 'extra-plan-executor' } })
    await root.loader.await()
    for (const entry of root.loader.entries()) entries.set(entry.options.id, entry)
    let toolSubagentRow = null
    const rowEntry = entries.get('tool-subagent')
    const toolSubagentMounted = rowEntry !== undefined && rowEntry.fiber !== undefined && rowEntry.fiber !== null && rowEntry.fiber.state === 2
    const fiberState = rowEntry === undefined ? 'undefined' : (rowEntry.fiber === undefined ? 'undefined' : (rowEntry.fiber === null ? 'null' : String(rowEntry.fiber.state)))
    check('组2 ' + mode + ' tool-subagent 三键行装载成功（provider/toolName/agentPreset），即宿主 assertProvider 通过', toolSubagentMounted, rowEntry === undefined ? 'loader entry missing' : 'fiberState=' + fiberState)
    if (rowEntry !== undefined) {
      const config = rowEntry.options !== undefined && rowEntry.options.config !== undefined ? rowEntry.options.config : {}
      toolSubagentRow = { provider: config.provider, toolName: config.toolName, agentPreset: config.agentPreset, keys: Object.keys(config).sort() }
    }
    check('组2 ' + mode + ' tool-subagent 配置恰三键且 agentPreset=extra-plan-executor', toolSubagentRow !== null && JSON.stringify(toolSubagentRow.keys) === JSON.stringify(['agentPreset', 'provider', 'toolName']) && toolSubagentRow.provider === 'spawn' && toolSubagentRow.toolName === 'subagent' && toolSubagentRow.agentPreset === 'extra-plan-executor', toolSubagentRow === null ? 'row missing' : JSON.stringify(toolSubagentRow))
    const spawner = root.subagents.getProvider('spawn')
    check('组2 ' + mode + ' spawn 提供者声明 agentPreset 能力且不继承父上下文', spawner !== undefined && spawner.capabilities !== undefined && spawner.capabilities.agentPreset === true && spawner.inheritsParentContext !== true, spawner === undefined ? 'provider missing' : JSON.stringify({ agentPreset: spawner.capabilities?.agentPreset, inherits: spawner.inheritsParentContext }))
    if (root.tools === undefined || root.tools === null || typeof root.tools.getAll !== 'function') throw new Error('root.tools service unavailable（0.3.0 tools 服务须提供 getAll 取数口径）')
    const rootSchemas = mode === 'native' ? namesOf(root.tools.getAll(root)) : namesOf(root.tools.registrations.getAll())
    check('组2 ' + mode + ' 委派工具 subagent 已注册到根工具面', rootSchemas.includes('subagent'), JSON.stringify(rootSchemas.slice(0, 12)))
    root.loader.root.remove('tool-subagent')
    await root.loader.await()
    check('组2 ' + mode + ' 摘除夹具根级委派行后子作用域不再继承 subagent 工具', !(mode === 'native' ? namesOf(root.tools.getAll(root)) : namesOf(root.tools.registrations.getAll())).includes('subagent'))

    const expectedModeByPreset = Object.freeze({
      'extra-plan-executor': 'workspace-write',
      'extra-plan-planner': 'read-only',
      'extra-plan-reviewer': 'workspace-write',
      'extra-plan-prober': 'read-only',
    })
    const sandboxPolicy = typeof root.get === 'function' ? root.get('sandboxPolicy') : undefined
    if (sandboxPolicy === undefined || sandboxPolicy === null || typeof sandboxPolicy.overrideOf !== 'function' || typeof sandboxPolicy.defaultMode !== 'string') throw new Error('sandboxPolicy service unavailable')
    const roleObservations = new Map()

    async function createChild(presetId, index) {
      const sessionId = 'role-preset-' + scenarioKey + '-' + presetId + '-' + String(index)
      const handle = await root.agents.create({
        sessionId,
        meta: { cwd: modeWorkspace, agentPreset: presetId, origin: 'subagent', delegationDepth: 1, isSeeded: false },
        setup: async (agentCtx) => {
          // AgentPresetRegistry 的 profile preflight 读取 ctx.baseUrl；真实 AgentLoop child context 不自动继承 Loader tree 元数据，按公开 Context.baseUrl 字段补齐同一 W fixture 基准。
          const childBaseUrl = agentCtx.baseUrl ?? root.baseUrl ?? resolutionBase
          if (typeof childBaseUrl !== 'string' || childBaseUrl === '') throw new Error('role-preset fixture resolution base unavailable')
          agentCtx.baseUrl = childBaseUrl
          const presets = agentCtx.get ? agentCtx.get('agentPresets') : undefined
          if (presets === undefined) throw new Error('agentPresets service unavailable in child setup')
          await presets.mount(agentCtx, presetId)
        },
      })
      const agent = handle.agent
      const session = agent === undefined || agent === null ? undefined : agent.session
      if (session === undefined || session === null || typeof session.snapshotEvents !== 'function') throw new Error('role-preset session snapshot unavailable')
      const snapshot = session.snapshotEvents()
      if (!Array.isArray(snapshot)) throw new Error('role-preset session snapshot is not an array')
      const modeEvents = snapshot.filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode')
      const expectedMode = expectedModeByPreset[presetId]
      if (typeof expectedMode !== 'string') throw new Error('role-preset expected mode unavailable for ' + presetId)
      const override = sandboxPolicy.overrideOf(session)
      const effectiveMode = override === undefined ? sandboxPolicy.defaultMode : override
      roleObservations.set(sessionId, { presetId, sessionId, snapshotSignature: JSON.stringify(snapshot), modeEvents, override, expectedMode, effectiveMode })
      handles.push(handle)
      return agent
    }
    const { createAgentRuntime } = await import('../../lib/agent-runtime.js')
    // createAgentRuntime 只接受 { getAgents, sandboxPolicy, warn }，此处按该签名传参。
    const runtime = createAgentRuntime({ getAgents: () => root.agents, sandboxPolicy, warn: () => {} })
    const mainSessionId = 'role-preset-' + scenarioKey + '-main'
    const mainHandle = await root.agents.create({
      sessionId: mainSessionId,
      meta: { cwd: modeWorkspace, isSeeded: false },
    })
    handles.push(mainHandle)
    const mainAgent = mainHandle.agent
    const mainSession = mainAgent === undefined || mainAgent === null ? undefined : mainAgent.session
    if (mainSession === undefined || mainSession === null || typeof mainSession.snapshotEvents !== 'function') throw new Error('role-preset main session snapshot unavailable')
    const mainInitialSnapshot = mainSession.snapshotEvents()
    if (!Array.isArray(mainInitialSnapshot)) throw new Error('role-preset main session snapshot is not an array')
    const mainInitialSnapshotSignature = JSON.stringify(mainInitialSnapshot)
    const mainInitialModeEvents = mainInitialSnapshot.filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode')
    const mainIsRootLike = mainSession.header !== undefined && mainSession.header !== null && mainSession.header.origin !== 'subagent' && mainSession.header.delegationDepth === undefined && runtime.isChild(mainAgent) === false
    check('组3 ' + scenarioKey + ' 真实主会话创建为非child root-like', mainIsRootLike, JSON.stringify({ id: mainSession.header?.id, origin: mainSession.header?.origin, delegationDepth: mainSession.header?.delegationDepth }))
    // Use the main preset's actual control and core plugin rows in an isolated composition.
    // Disable bootstrap so its temporary allowlist cannot hide a regression.
    const waitMainGroup = mainDefinition.plugins.find((row) => row.id === 'extra-plan-group')
    const waitPlugin = waitMainGroup.config.find((row) => row.id === 'extra-plan')
    const waitControl = mainDefinition.plugins.find((row) => row.id === 'delegation').config.find((row) => row.id === 'tool-subagent-control')
    const waitMainDefinition = {
      id: 'wait-fixture-main',
      plugins: [waitControl, { ...waitPlugin, config: { ...waitPlugin.config, anchoredBootstrap: false } }],
    }
    adapters.push(await root.plugin(AgentPresetAdapter, waitMainDefinition))
    adapters.push(await root.plugin(AgentPresetAdapter, { id: 'wait-fixture-control', plugins: [{ ...waitControl, config: { ...waitControl.config, interrupt: true } }] }))

    async function createWaitFixture(label, presetId, depth = 0, parent = undefined) {
      const handle = await root.agents.create({
        sessionId: 'role-preset-' + scenarioKey + '-wait-' + label,
        meta: { cwd: modeWorkspace, agentPreset: presetId, isSeeded: false, ...(depth === 0 ? {} : { origin: 'subagent', delegationDepth: depth }) },
        setup: async (agentCtx) => {
          agentCtx.baseUrl = agentCtx.baseUrl ?? root.baseUrl ?? resolutionBase
          const presets = agentCtx.get('agentPresets')
          if (parent === undefined) await presets.mount(agentCtx, presetId)
          else presets.composeFrom(agentCtx, parent.ctx)
        },
      })
      handles.push(handle)
      return handle.agent
    }

    async function checkScopedTools(label, agent, expected) {
      const reach = await reachableToolNames(agent)
      for (const toolName of ['wait_agent', 'interrupt_agent']) {
        const scopedLabel = 'SCOPED_TOOL ' + scenarioKey + ' ' + label + ' ' + toolName + ' reach + ' + mode
        if (!reach.observed) {
          // PTC 未观测：expected=false 且有装配时核对 F 结构合同；其余情形保留结构化 INCOMPLETE（含 expected 正负对照）。
          if (mode === 'ptc' && expected === false && reach.assembly !== null && reach.assembly !== undefined) {
            check(scopedLabel, JSON.stringify([...reach.declaredNames].sort()) === JSON.stringify(['run_code']) && !reach.sectionNames.includes('tools:sdk') && reach.toolArgsMapPresent === false, JSON.stringify({ scenarioKey, role: label, mode, sdkObserved: false, expected, detail: reach.error, declaredNames: reach.declaredNames, sectionNames: reach.sectionNames, toolArgsMapPresent: reach.toolArgsMapPresent }))
          } else {
            incompleteCheck(scopedLabel, JSON.stringify({ scenarioKey, role: label, mode, sdkObserved: false, expected, detail: reach.error }))
          }
          continue
        }
        const observed = reach.names.includes(toolName)
        check(scopedLabel, observed === expected, JSON.stringify({ observed, expected, mode, sdkObserved: reach.observed }))
      }
    }

    const waitMainAgent = await createWaitFixture('main', waitMainDefinition.id)
    const waitChildAgent = await createWaitFixture('child', waitMainDefinition.id, 1, waitMainAgent)
    const waitNestedAgent = await createWaitFixture('nested', waitMainDefinition.id, 2, waitChildAgent)
    await checkScopedTools('main', waitMainAgent, false)
    await checkScopedTools('child', waitChildAgent, false)
    await checkScopedTools('nested', waitNestedAgent, false)
    const waitUnmanagedAgent = await createWaitFixture('unmanaged', 'wait-fixture-control')
    await checkScopedTools('unmanaged', waitUnmanagedAgent, true)
    const waitMainFace = await reachableToolNames(waitMainAgent)
    const waitMainKeepLabel = 'SCOPED_TOOL ' + scenarioKey + ' 主会话保留 send_message/list_agents'
    const waitMainKeepExpected = ['send_message', 'list_agents']
    if (waitMainFace.observed) {
      check(waitMainKeepLabel, waitMainKeepExpected.every((name) => waitMainFace.names.includes(name)), JSON.stringify({ observed: waitMainFace.names, sdkObserved: waitMainFace.observed }))
    } else {
      incompleteCheck(waitMainKeepLabel, JSON.stringify({ scenarioKey, role: 'main', mode, sdkObserved: false, expected: 'keep', detail: waitMainFace.error }))
    }

    const plannerAgent = await createChild('extra-plan-planner', 1)
    check('组3 ' + mode + ' planner 子会话 header.agentPreset === extra-plan-planner', plannerAgent.session.header.agentPreset === 'extra-plan-planner', String(plannerAgent.session.header.agentPreset))
    check('组3 ' + mode + ' isPlannerChild(planner 子会话) === true', runtime.isPlannerChild(plannerAgent) === true)
    check('组3 ' + mode + ' isPlannerChild(主会话/非 planner 子会话) === false', runtime.isPlannerChild({ session: { header: { id: 'planner-like-main', cwd: modeWorkspace }, snapshotEvents: () => [] } }) === false)

    const executorAgent = await createChild('extra-plan-executor', 2)
    const executorTools = await reachableToolNames(executorAgent)
    const FORBIDDEN = ['subagent', 'ask_user_question', 'todo_write']
    if (executorTools.observed) {
      check('组4 ' + scenarioKey + ' executor 工具面不含 subagent/ask_user_question/todo_write', FORBIDDEN.every((name) => !executorTools.names.includes(name)), JSON.stringify(FORBIDDEN.filter((name) => executorTools.names.includes(name))))
      check('组4 ' + scenarioKey + ' executor 工具面含 write 与 edit', executorTools.names.includes('write') && executorTools.names.includes('edit'), JSON.stringify(executorTools.names))
    } else {
      incompleteCheck('组4 ' + scenarioKey + ' executor 工具面不含 subagent/ask_user_question/todo_write', JSON.stringify({ scenarioKey, role: 'executor', mode, sdkObserved: false, detail: executorTools.error, expected: 'absent', names: executorTools.names }))
      incompleteCheck('组4 ' + scenarioKey + ' executor 工具面含 write 与 edit', JSON.stringify({ scenarioKey, role: 'executor', mode, sdkObserved: false, detail: executorTools.error, expected: ['write', 'edit'], names: executorTools.names }))
    }
    output.detail('EXECUTOR_TOOLS=' + JSON.stringify({ scenarioKey, mode, sdkObserved: executorTools.observed, tools: executorTools.names, detail: executorTools.error ?? null }))
    const reviewerAgent = await createChild('extra-plan-reviewer', 3)
    const proberAgent = await createChild('extra-plan-prober', 4)
    const childSessionCases = [['executor', executorAgent], ['planner', plannerAgent], ['reviewer', reviewerAgent], ['prober', proberAgent]]
    for (const [roleName, agent] of childSessionCases) {
      const session = agent.session
      const observation = roleObservations.get(session.header.id)
      const currentSnapshot = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : null
      const currentSnapshotSignature = Array.isArray(currentSnapshot) ? JSON.stringify(currentSnapshot) : null
      const currentModeEvents = Array.isArray(currentSnapshot) ? currentSnapshot.filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode') : []
      const snapshotUnchanged = observation !== undefined && currentSnapshotSignature === observation.snapshotSignature
      const modeEventsUnchanged = observation !== undefined && JSON.stringify(currentModeEvents) === JSON.stringify(observation.modeEvents)
      // 成功 detail 仅布尔/长度/sha256；失败才附首差索引、有限前后窗口与 modeEvents 差异摘要。完整快照仍留在内存观察与落盘 trace 中。
      const snapshotOk = snapshotUnchanged && modeEventsUnchanged
      const snapshotBase = { id: session.header.id, snapshotUnchanged, modeEventsUnchanged, initialSignature: signatureSummary(observation?.snapshotSignature ?? null), finalSignature: signatureSummary(currentSnapshotSignature) }
      const snapshotDetail = snapshotOk ? JSON.stringify(snapshotBase) : JSON.stringify({ ...snapshotBase, firstDiff: firstDiffWindow(observation?.snapshotSignature ?? null, currentSnapshotSignature), modeEventsDiff: modeEventsDiffSummary(observation?.modeEvents ?? [], currentModeEvents) })
      check('组3 ' + scenarioKey + ' ' + roleName + ' 所有child创建后snapshot未串改', snapshotOk, snapshotDetail)
      output.detail('CHILD_SESSION_STATE=' + JSON.stringify({ scenario: scenarioKey, role: roleName, preset: session.header.agentPreset, id: session.header.id, snapshotUnchanged, modeEventsUnchanged, initialModeEvents: observation?.modeEvents ?? [], finalModeEvents: currentModeEvents }))
    }
    const mainCurrentSnapshot = mainSession.snapshotEvents()
    const mainCurrentSnapshotSignature = Array.isArray(mainCurrentSnapshot) ? JSON.stringify(mainCurrentSnapshot) : null
    const mainCurrentModeEvents = Array.isArray(mainCurrentSnapshot) ? mainCurrentSnapshot.filter((event) => event !== null && typeof event === 'object' && event.type === 'sandbox/mode') : []
    const mainSnapshotUnchanged = mainCurrentSnapshotSignature === mainInitialSnapshotSignature
    const mainModeEventsUnchanged = JSON.stringify(mainCurrentModeEvents) === JSON.stringify(mainInitialModeEvents)
    const mainSnapshotOk = mainIsRootLike && mainSnapshotUnchanged && mainModeEventsUnchanged
    const mainSnapshotBase = { id: mainSession.header?.id, mainIsRootLike, mainSnapshotUnchanged, mainModeEventsUnchanged, initialSignature: signatureSummary(mainInitialSnapshotSignature), finalSignature: signatureSummary(mainCurrentSnapshotSignature) }
    const mainSnapshotDetail = mainSnapshotOk ? JSON.stringify(mainSnapshotBase) : JSON.stringify({ ...mainSnapshotBase, firstDiff: firstDiffWindow(mainInitialSnapshotSignature, mainCurrentSnapshotSignature), modeEventsDiff: modeEventsDiffSummary(mainInitialModeEvents, mainCurrentModeEvents) })
    check('组3 ' + scenarioKey + ' 真实主会话在所有child创建后无状态串改或sandbox/mode append', mainSnapshotOk, mainSnapshotDetail)
    output.detail('ROOT_SESSION_STATE=' + JSON.stringify({ scenario: scenarioKey, role: 'root', id: mainSession.header?.id, rootLike: mainIsRootLike, snapshotUnchanged: mainSnapshotUnchanged, modeEventsUnchanged: mainModeEventsUnchanged, initialModeEvents: mainInitialModeEvents, finalModeEvents: mainCurrentModeEvents }))
    const plannerTools = await reachableToolNames(plannerAgent)
    const hasReadAndShell = (names) => names.includes('read') && (names.includes('pwsh') || names.includes('bash'))
    const plannerToolLabel = '组5 ' + scenarioKey + ' planner 工具面含 read 及可用 shell（pwsh/bash），不含 write/edit'
    const plannerFaceDetail = JSON.stringify({ scenarioKey, role: 'planner', mode, sdkObserved: plannerTools.observed, detail: plannerTools.error, names: plannerTools.names, declaredNames: plannerTools.declaredNames, sectionNames: plannerTools.sectionNames, toolArgsMapPresent: plannerTools.toolArgsMapPresent })
    if (plannerTools.observed) {
      check(plannerToolLabel, hasReadAndShell(plannerTools.names) && !plannerTools.names.includes('write') && !plannerTools.names.includes('edit'), plannerFaceDetail)
    } else if (mode === 'ptc') {
      check('组5 ' + scenarioKey + ' planner PTC F 声明面与顶层恰为 run_code 且不发布 tools:sdk', JSON.stringify([...plannerTools.declaredNames].sort()) === JSON.stringify(['run_code']) && JSON.stringify(namesOf(plannerTools.assembly.tools)) === JSON.stringify(['run_code']) && !plannerTools.sectionNames.includes('tools:sdk') && plannerTools.toolArgsMapPresent === false, plannerFaceDetail)
    } else {
      incompleteCheck(plannerToolLabel, plannerFaceDetail)
    }
    // M1（组5）真实收窄口径：宿主 tools.getAll(agent) 是 registry 视图（不含 `when` 判据、scope 自有注册豁免 restrict），
    // 模型可见面必须取「本步 admission」（ToolStep.capture 的 declarations）口径，才与真实会话 F 面 toolNames 同源。
    // F 相位在首个 durable tool/call 前；Native 声明只允许 read 与宿主可见 shell。
    const plannerSnapshotEvents = typeof plannerAgent.session.snapshotEvents === 'function' ? plannerAgent.session.snapshotEvents() : []
    const plannerSawToolCall = Array.isArray(plannerSnapshotEvents) && plannerSnapshotEvents.some((event) => event !== null && typeof event === 'object' && (event.type === 'tool/call' || (Array.isArray(event.type) && event.type.includes('tool/call'))))
    const plannerPhase = plannerSawToolCall ? 'L' : 'F'
    check('组5 ' + scenarioKey + ' 夹具相位判定为 F（planner 未落盘 tool/call 事件）', plannerPhase === 'F', JSON.stringify({ phase: plannerPhase, toolCallSeen: plannerSawToolCall, events: plannerSnapshotEvents.length }))
    // 两模式统一取 ToolStep.capture 声明面；PTC 复用同一观测 face，不二次装配。
    const plannerStep = ToolStep.capture(root.tools, plannerAgent)
    const plannerStepNames = namesOf(plannerStep.declarations)
    const plannerStepSorted = [...plannerStepNames].sort()
    const allowedNativeF = new Set(['read', 'pwsh', 'bash'])
    const isNativeF = (names) => hasReadAndShell(names) && names.every((name) => allowedNativeF.has(name)) && new Set(names).size === names.length
    const plannerFLabel = '组5 ' + scenarioKey + ' F 相位 planner 仅含 read 及至少一种 shell（pwsh/bash）'
    const ptcPlannerFLabel = '组5 ' + scenarioKey + ' F 相位 planner 仅声明 run_code、sections 恰 extra-plan-bootstrap+tool:read 且无 tools:sdk'
    const plannerFDetail = JSON.stringify({ phase: plannerPhase, admitted: plannerStepNames, registryFace: plannerTools.names, forbiddenPresent: plannerStepNames.filter((name) => !allowedNativeF.has(name)), sdkObserved: plannerTools.observed, detail: plannerTools.error ?? null, declaredNames: plannerTools.declaredNames, sectionNames: plannerTools.sectionNames, toolArgsMapPresent: plannerTools.toolArgsMapPresent })
    if (mode === 'native') {
      const accepted = [['pwsh', 'read'], ['read', 'bash'], ['bash', 'read', 'pwsh']]
      const rejected = [['pwsh'], ['read'], ['read', 'bash', 'write'], ['read', 'pwsh', 'edit'], ['read', 'pwsh', 'web_search'], ['read', 'bash', 'cordis_inspect'], ['read', 'pwsh', 'save_plan']]
      check('组5 ' + scenarioKey + ' Native F 接受三种 shell 组合，拒绝缺项或额外工具', accepted.every(isNativeF) && rejected.every((names) => !isNativeF(names)))
      check(plannerFLabel, plannerPhase === 'F' && isNativeF(plannerStepNames), plannerFDetail)
    } else if (mode === 'ptc') {
      check(ptcPlannerFLabel, plannerPhase === 'F' && JSON.stringify(plannerStepSorted) === JSON.stringify(['run_code']) && JSON.stringify(plannerTools.sectionNames) === JSON.stringify(['extra-plan-bootstrap', 'tool:read']) && plannerTools.toolArgsMapPresent === false, plannerFDetail)
    } else {
      incompleteCheck(plannerFLabel, JSON.stringify({ scenarioKey, role: 'planner', mode, sdkObserved: false, detail: plannerTools.error, phase: plannerPhase, admitted: plannerStepNames }))
    }
    output.detail('PLANNER_TOOLS=' + JSON.stringify({ scenarioKey, mode, sdkObserved: plannerTools.observed, tools: plannerTools.names, detail: plannerTools.error ?? null, declaredNames: plannerTools.declaredNames, sectionNames: plannerTools.sectionNames, toolArgsMapPresent: plannerTools.toolArgsMapPresent }))

    const CONTROL_BINDING_NAMES = ['send_message', 'interrupt_agent']
    const CORDIS_BINDING_NAMES = ['cordis_inspect']
    // creativeMode 取值：夹具装载 definition 的 extra-plan 插件行 config（主 definition 走 group 行内嵌、角色行直挂）。
    // 组8 可见面断言按它分支：C=0 时被 agent 作用域 restrict deny 过滤、C=1 时完整可见；registry 注册恒定。
    const extraPlanRowConfigOf = (definition) => {
      const pluginRows = definition !== null && definition !== undefined && Array.isArray(definition.plugins) ? definition.plugins : []
      const direct = pluginRows.find((row) => row !== null && typeof row === 'object' && row.id === 'extra-plan')
      if (direct !== undefined) return direct.config !== null && typeof direct.config === 'object' ? direct.config : undefined
      const group = pluginRows.find((row) => row !== null && typeof row === 'object' && row.id === 'extra-plan-group')
      const nested = group !== undefined && Array.isArray(group.config) ? group.config.find((row) => row !== null && typeof row === 'object' && row.id === 'extra-plan') : undefined
      return nested !== undefined && nested.config !== null && typeof nested.config === 'object' ? nested.config : undefined
    }
    const declaredCreativeModes = definitions.map((definition) => extraPlanRowConfigOf(definition)?.creativeMode)
    const creativeMode = declaredCreativeModes.length > 0 && declaredCreativeModes.every((value) => value === true)
    check('组8 ' + mode + ' 夹具 creativeMode 声明一致且可判定可见面分支', declaredCreativeModes.every((value) => typeof value === 'boolean') && new Set(declaredCreativeModes).size === 1, JSON.stringify({ declared: declaredCreativeModes, creativeMode }))
    const roleCases = [['executor', executorAgent], ['planner', plannerAgent], ['reviewer', reviewerAgent], ['prober', proberAgent]]
    for (const [roleName, agent] of roleCases) {
      const observation = roleObservations.get(agent.session.header.id)
      const expectedMode = expectedModeByPreset[agent.session.header.agentPreset]
      const expectedOverride = expectedMode
      const lastModeEvent = observation === undefined || observation.modeEvents.length === 0 ? null : observation.modeEvents.at(-1)
      const lastEventMode = lastModeEvent === null ? undefined : lastModeEvent?.data?.mode
      const modeEventCount = 1
      const modeOk = observation !== undefined && observation.override === expectedOverride && observation.effectiveMode === expectedMode && observation.modeEvents.length === modeEventCount && (lastModeEvent === null ? modeEventCount === 0 : lastEventMode === expectedMode)
      check('组3 ' + scenarioKey + ' ' + roleName + ' 创建后固定mode/override', modeOk, JSON.stringify({ expectedMode, expectedOverride: expectedOverride ?? null, override: observation?.override ?? null, effectiveMode: observation?.effectiveMode ?? null, modeEvents: observation?.modeEvents ?? [] }))
      output.detail('ROLE_SESSION=' + JSON.stringify({ scenario: scenarioKey, mode, defaultSandboxMode, role: roleName, preset: agent.session.header.agentPreset, id: agent.session.header.id, override: observation?.override ?? null, lastMode: observation?.effectiveMode ?? null, lastModeEvent, childModeEvents: observation?.modeEvents ?? [] }))
      await checkScopedTools(roleName, agent, false)
      // 每角色只装配/取得一次 tool face：checkScopedTools 已取得，后续组4/组8/PTC 全部复用同一缓存观测对象。
      const face = await reachableToolNames(agent)
      const schemaObserved = face.observed === true
      const schemaNames = Array.isArray(face.names) ? face.names : []
      if (roleName === 'reviewer') {
        const reviewerLabel = '组4 ' + scenarioKey + ' reviewer 工具面不含 write/edit'
        if (schemaObserved) check(reviewerLabel, !schemaNames.includes('write') && !schemaNames.includes('edit'), JSON.stringify(schemaNames))
        else incompleteCheck(reviewerLabel, JSON.stringify({ scenarioKey, role: roleName, mode, sdkObserved: false, detail: face.error, expected: 'absent', names: schemaNames }))
      }
      const bindingDefinitions = CONTROL_BINDING_NAMES.map((name) => root.tools.get(name, agent))
      const bindingNames = bindingDefinitions.map((definition) => definition === undefined || definition === null ? undefined : definition.name)
      // 口径 B：registry 层（不带 agent 作用域）该名必须仍是真实定义——C=0 只走 agent 作用域 restrict deny，不改注册表。
      const cordisRegistryDefinitions = CORDIS_BINDING_NAMES.map((name) => root.tools.get(name))
      const cordisRegistryNames = cordisRegistryDefinitions.map((definition) => definition === undefined || definition === null ? undefined : definition.name)
      const cordisDefinitions = CORDIS_BINDING_NAMES.map((name) => root.tools.get(name, agent))
      const cordisNames = cordisDefinitions.map((definition) => definition === undefined || definition === null ? undefined : definition.name)
      const controlBindingsAbsent = bindingNames.every((name) => name === undefined)
      const cordisRegistryOk = mode === 'native' ? CORDIS_BINDING_NAMES.every((name, index) => cordisRegistryNames[index] === name) : namesOf(root.tools.registrations.getAll()).includes('cordis_inspect')
      // 逐名记录 schemas/get(agent) 两处观测：C=1 要求 inSchemas&&bound；C=0 要求 !inSchemas&&!bound（仅单侧残留即失败）。
      const cordisAgentVisible = CORDIS_BINDING_NAMES.map((name, index) => ({ name, inSchemas: schemaNames.includes(name), bound: cordisNames[index] === name }))
      const cordisBoundOk = creativeMode ? cordisAgentVisible.every((item) => item.bound) : cordisAgentVisible.every((item) => !item.bound)
      // 独立保护核对：get(name,agent)/registry 层不依赖 SDK 文本，SDK 缺失时仍必须核对。
      check('组8 ' + mode + ' ' + roleName + ' get(name,agent)/registry 绑定独立保护（C=1 真实定义、C=0 get 侧缺席）', controlBindingsAbsent && cordisRegistryOk && cordisBoundOk, JSON.stringify({ creativeMode, mode, role: roleName, sdkObserved: schemaObserved, control: bindingNames, cordisRegistry: cordisRegistryNames, cordis: cordisNames, visible: cordisAgentVisible }))
      const controlAbsent = CONTROL_BINDING_NAMES.every((name, index) => !schemaNames.includes(name) && bindingNames[index] === undefined)
      const cordisVisibleOk = creativeMode
        ? cordisAgentVisible.every((item) => item.inSchemas && item.bound)
        : cordisAgentVisible.every((item) => !item.inSchemas && !item.bound)
      const cordisOk = cordisRegistryOk && cordisVisibleOk
      const group8Label = '组8 ' + mode + ' ' + roleName + ' schemas/get 无 send/interrupt 且 Cordis 单工具为真实定义'
      const group8Detail = JSON.stringify({ scenarioKey, role: roleName, mode, sdkObserved: schemaObserved, creativeMode, names: schemaNames, control: bindingNames, cordisRegistry: cordisRegistryNames, cordis: cordisNames, visible: cordisAgentVisible, detail: face.error ?? null, declaredNames: face.declaredNames, sectionNames: face.sectionNames, toolArgsMapPresent: face.toolArgsMapPresent })
      if (schemaObserved) check(group8Label, controlAbsent && cordisOk, group8Detail)
      else if (mode === 'ptc' && face.assembly !== null && face.assembly !== undefined) check(group8Label, JSON.stringify([...face.declaredNames].sort()) === JSON.stringify(['run_code']) && !face.sectionNames.includes('tools:sdk') && face.toolArgsMapPresent === false && controlBindingsAbsent && cordisRegistryOk && cordisBoundOk, group8Detail)
      else incompleteCheck(group8Label, group8Detail)
      if (mode === 'ptc') {
        // 复用角色循环同一 face（reachableToolNames 每角色只装配一次），不在 try 外二次 sdkFaceOf；缺失 SDK 不含糊成空 names PASS。
        const assembly = face.assembly
        const assemblyAvailable = assembly !== null && assembly !== undefined
        const assemblyError = face.error === null || face.error === undefined ? '' : String(face.error)
        const assemblySections = assemblyAvailable && Array.isArray(assembly.sections) ? assembly.sections : []
        const assemblyTools = assemblyAvailable ? namesOf(assembly.tools) : []
        const ptcObserved = face.observed === true
        const sectionsDetail = { scenarioKey, role: roleName, mode, sdkObserved: ptcObserved, topLevel: assemblyTools, sections: assemblySections.map((section) => section.name), assemblyError }
        // 顶层只由 available assembly.tools 判定；装配异常属于证据缺口，记 INCOMPLETE 而非伪 FAIL。
        if (assemblyAvailable) check('组8 ' + mode + ' ' + roleName + ' PTC F 顶层仅 run_code', assemblyTools.length === 1 && assemblyTools[0] === 'run_code', JSON.stringify(sectionsDetail))
        else incompleteCheck('组8 ' + mode + ' ' + roleName + ' PTC F 顶层仅 run_code', JSON.stringify({ scenarioKey, role: roleName, mode, sdkObserved: false, detail: assemblyError === '' ? 'assembly unavailable' : assemblyError, assemblyAvailable }))
        // SDK 文本负向证据独立成条：仅 sdkObserved 时按解析键名判定，缺失记独立 INCOMPLETE。
        const sdkNegativeLabel = '组8 ' + mode + ' ' + roleName + ' PTC SDK 文本无 send_message/interrupt_agent'
        const sdkNegativeOk = !schemaNames.includes('send_message') && !schemaNames.includes('interrupt_agent')
        if (ptcObserved) check(sdkNegativeLabel, sdkNegativeOk, JSON.stringify({ scenarioKey, role: roleName, mode, sdkObserved: true, sdkKeys: schemaNames, send_message: schemaNames.includes('send_message'), interrupt_agent: schemaNames.includes('interrupt_agent') }))
        else if (assemblyAvailable && !face.sectionNames.includes('tools:sdk') && face.toolArgsMapPresent === false) check('组8 ' + mode + ' ' + roleName + ' PTC F 不发布 tools:sdk 段且无 SDK 绑定声明', !face.sectionNames.includes('tools:sdk') && face.toolArgsMapPresent === false && schemaNames.length === 0, JSON.stringify({ scenarioKey, role: roleName, mode, sdkObserved: false, detail: assemblyError === '' ? 'PTC F 相位按结构合同核对' : assemblyError, declaredNames: face.declaredNames, sectionNames: face.sectionNames, toolArgsMapPresent: face.toolArgsMapPresent, sdkKeys: schemaNames }))
        else incompleteCheck(sdkNegativeLabel, JSON.stringify({ scenarioKey, role: roleName, mode, sdkObserved: false, detail: assemblyError === '' ? 'PTC SDK 工具面未观测' : assemblyError, sdkKeys: schemaNames }))
        output.detail('ROLE_BINDING=' + JSON.stringify({ scenarioKey, mode, role: roleName, phase: 'F', creative: false, sdkObserved: ptcObserved, sdkKeys: schemaNames, schemas: schemaNames, controlBindings: bindingNames, cordisBindings: cordisNames, visible: cordisAgentVisible, topLevel: assemblyTools, sdkControlAbsent: ptcObserved ? sdkNegativeOk : 'NOT-RUN', sdkCordisObserved: ptcObserved ? schemaNames.includes('cordis_inspect') : null, assemblyError: assemblyError === '' ? null : assemblyError, declaredNames: face.declaredNames, sectionNames: face.sectionNames, toolArgsMapPresent: face.toolArgsMapPresent }))
      } else {
        output.detail('ROLE_BINDING=' + JSON.stringify({ scenarioKey, mode, role: roleName, phase: 'native', creative: false, sdkObserved: 'NOT-RUN', schemas: schemaNames, controlBindings: bindingNames, cordisBindings: cordisNames, visible: cordisAgentVisible, sdkControlAbsent: 'NOT-RUN' }))
      }
    }

    let plannerPrompt = ''
    let plannerAssembly = null
    try {
      plannerAssembly = await root.systemPrompt.assemble(assembleContextFor(plannerAgent))
      plannerPrompt = sectionTexts(plannerAssembly)
    } catch (error) {
      plannerPrompt = ''
      output.error('ASSEMBLE_ERROR=' + JSON.stringify({ mode, role: 'planner', phase: mode === 'ptc' ? 'F' : 'native', creative: false, error: error instanceof Error ? error.message : String(error) }))
    }
    const rolePersona = ROLE_PERSONAS['extra-plan-planner']
    const roleDefinition = definitions.find((item) => item.id === 'extra-plan-planner')
    const rolePrefix = roleDefinition?.plugins?.find((row) => row.id === 'persona')?.config?.prefix
    check('组6 ' + mode + ' planner personaPrefix 基础注册层保持原文（不证明最终请求）', typeof rolePersona === 'string' && rolePersona !== '' && rolePrefix === rolePersona, 'prefixLen=' + String(typeof rolePrefix === 'string' ? rolePrefix.length : 0))
    check('组6 ' + mode + ' planner assembleContextFor 返回文本（不把基础 persona 当最终请求）', plannerPrompt !== '', 'promptLen=' + String(plannerPrompt.length))
    check('组6 ' + mode + ' planner 组装输出不含主会话 persona 前缀', plannerPrompt !== '' && MAIN_PERSONA_SENTINEL !== '' && !plannerPrompt.includes(MAIN_PERSONA_SENTINEL))
    output.detail('ASSEMBLY=' + JSON.stringify({ mode, role: 'planner', phase: mode === 'ptc' ? 'F' : 'native', creative: false, textObserved: plannerPrompt !== '', sectionNames: plannerAssembly === null ? [] : plannerAssembly.sections.map((section) => section.name), contextNames: plannerAssembly === null ? [] : plannerAssembly.contexts.map((context) => context.name) }))

    let fallbackOk = false
    let fallbackDetail = ''
    try {
      const projected = definitionWithProjection({ toolPresentationMode: 'both' })
      const executorRows = projected.plugins.filter((item) => item.id === 'tool-executor-native' || item.id === 'tool-executor-ptc')
      fallbackOk = executorRows.length === 1 && executorRows[0].id === 'tool-executor-native' && executorRows[0].config === undefined
      fallbackDetail = executorRows.length === 0 ? 'row missing' : JSON.stringify(executorRows)
    } catch (error) {
      fallbackDetail = error instanceof Error ? error.message : String(error)
    }
    check('组7 ' + mode + ' 旧值 both 回落 native 且不抛错', fallbackOk, fallbackDetail)
    const nativeProjected = definitionWithProjection({ toolPresentationMode: 'ptc' })
    check('组7 ' + mode + ' 合法值 ptc 原样投影为 ptc executor 行（回落只作用于旧值）', nativeProjected.plugins.find((item) => item.id === 'tool-executor-ptc') !== undefined && nativeProjected.plugins.find((item) => item.id === 'tool-executor-ptc').config === undefined)
  } catch (error) {
    incompleteCheck('角色预设宿主回归集成层[' + scenarioKey + '] (mode=' + mode + ', defaultSandboxMode=' + defaultSandboxMode + ')', error instanceof Error ? error.stack || error.message : String(error))
  } finally {
    // 逐 adapter 清理：拒绝或同步抛出只报告，不逃出 finally，也不阻断其余 adapter/handles/root 与后续场景；不改变退出分类。
    const adapterDisposeFailures = []
    for (const [index, adapter] of adapters.entries()) {
      if (typeof adapter !== 'function') continue
      try { await adapter() } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        adapterDisposeFailures.push({ index, message })
        output.error('宿主 adapter dispose failed [' + scenarioKey + ' adapter#' + String(index) + ']：' + message)
      }
    }
    if (adapterDisposeFailures.length > 0) output.error('宿主 adapter dispose 汇总 [' + scenarioKey + ']：失败 ' + String(adapterDisposeFailures.length) + ' 项；已继续清理其余 handles 与 Cordis root')
    for (const handle of handles) {
      try { await handle.dispose() } catch (error) { output.error('宿主 handle dispose failed: ' + (error instanceof Error ? error.message : String(error))) }
    }
    if (root !== undefined) {
      try { if (root.fiber !== undefined && typeof root.fiber.dispose === 'function') await root.fiber.dispose() } catch (error) { output.error('Cordis root dispose failed: ' + (error instanceof Error ? error.message : String(error))) }
    }
  }
}

for (const mode of ['native', 'ptc']) {
  for (const defaultSandboxMode of ['read-only', 'workspace-write']) {
    await runMode(mode, defaultSandboxMode)
  }
}
if (fail === 0 && incomplete === 0) {
  output.emit('CONTROL_BINDINGS=四角色 native 直取与 PTC SDK 文本无 send_message/interrupt_agent；PTC 锚定首轮（F）仅声明 run_code 且不发布 tools:sdk；Cordis 单工具 schemas/get 真实存在；真实投递/中断=HUMAN/NOT-RUN；createChild 非 managedActivation')
} else {
  output.emit('CONTROL_BINDINGS=NOT-CONCLUDED 未成立：失败 ' + String(fail) + '，INCOMPLETE ' + String(incomplete) + '，不得视为四角色均正常；真实投递/中断=HUMAN/NOT-RUN；createChild 非 managedActivation')
}
output.emit('HUMAN 真实 provider/模型行为/GUI/生产 profile/消息投递/中断生命周期: 未核实，不计 PASS；native/PTC 呈现面仅完成结构与静态核对')
output.emit('首失败=' + (firstFailure === null ? '无' : firstFailure.label + ' @line ' + String(firstFailure.line)))
output.emit('通过 ' + pass + ', 失败 ' + fail + ', INCOMPLETE ' + incomplete)
process.exitCode = fail === 0 && incomplete === 0 ? 0 : 1
for (const [key, value] of Object.entries(previousEnv)) {
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}
