// 当前 settings 行解析/补齐回归：旧输入只作旁路哨兵，不再提供任何生产值。
// 所有 fixture 均在 W 内存/临时目录；不访问或写入生产 profile、DSH_HOME 或真实会话。
import { readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { join } from 'node:path'
import { makeFixtureDir } from '../_shared/workspace-paths.mjs'
import { createPathContext } from '../../lib/path-policy.js'
import { fileURLToPath } from 'node:url'
import { DEFAULT_SETTINGS } from '../../lib/preset-defaults.generated.js'
import { GATE_WORD_FIELDS, validateGateWords } from '../../lib/gate-words.js'
import { createOutput } from '../_shared/test-output.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { optionalHost: true })
const presetSettings = await import('../../lib/preset-settings.js')
const presetSyncModule = await import('../../lib/preset-sync.js')

const {
  SETTING_DEFINITIONS, SETTINGS_ROW_ID, SETTINGS_ROW_NAME, PROJECTION_SETTING_DEFINITIONS,
  HOST_ROW_IDS, MODE_BY_ROW_ID, captureRowSettings, parsePresetYaml,
} = presetSettings
const {
  assetDefinition,
  roleDefinitionOf,
  roleDefinitionsWithPresentation,
  resolveUnifiedConfig,
  restateSettingsConfig,
  syncPreset,
} = presetSyncModule

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const ASSET = join(ROOT, 'assets/presets/extra-plan/agent.cordis.yml')

function findTemplateGateWords(value) {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findTemplateGateWords(item)
      if (found !== undefined) return found
    }
    return undefined
  }
  if (value === null || typeof value !== 'object') return undefined
  if (value.id === 'extra-plan' && value.config !== null && typeof value.config === 'object' && value.config.gateWords !== undefined) return structuredClone(value.config.gateWords)
  for (const child of Object.values(value)) {
    const found = findTemplateGateWords(child)
    if (found !== undefined) return found
  }
  return undefined
}

const gate = findTemplateGateWords(parsePresetYaml(readFileSync(ASSET, 'utf8')))
if (gate === undefined) throw new Error('模板缺少 extra-plan gateWords')
const migrationFixture = makeFixtureDir({ label: 'settings-migration' })
const MIGRATION_PATH_CONTEXT = createPathContext({ hostDataRoot: migrationFixture.root })
const frozenDefaults = Object.freeze({ ...DEFAULT_SETTINGS })
const descriptorKeys = SETTING_DEFINITIONS.map((item) => item.key)
const expectedKeys = 'anchoredBootstrap|creativeMode|toolPresentationMode|runcodeCatchGate|crossProviderPlannerModel|plannerModel|plannerPromptSuffix|exploreBudget|modelProbeTimeoutSeconds|otherAgentModel|plannerReasoningEffort|otherAgentReasoningEffort|reviewerUsesPlannerModel'
const defaultGlobalAfter = () => ({ ...frozenDefaults, gateWords: structuredClone(gate) })
const invalidGate = { routeMain: 'not-valid' }
const complete = {
  anchoredBootstrap: true,
  creativeMode: false,
  toolPresentationMode: 'native',
  runcodeCatchGate: false,
  crossProviderPlannerModel: false,
  plannerModel: 'authority-model',
  plannerPromptSuffix: 'authority-suffix',
  exploreBudget: 31,
  modelProbeTimeoutSeconds: 7,
  otherAgentModel: 'authority-other',
  plannerReasoningEffort: 'authority-planner-effort',
  otherAgentReasoningEffort: 'authority-other-effort',
  reviewerUsesPlannerModel: false,
  gateWords: structuredClone(gate),
}
const legacyGate = Object.fromEntries(GATE_WORD_FIELDS.map((item) => [item.field, 'legacy-' + item.field]))
const legacySentinelValues = Object.freeze({ toolPresentationMode: 'ptc', plannerModel: 'legacy-model', exploreBudget: 7 })

let pass = 0
let fail = 0
const output = createOutput({ argv: process.argv.slice(2) })
function check(label, condition, expected = true, actual = condition) {
  if (condition) pass += 1
  else fail += 1
  output.assertion(condition, label, expected, actual)
}
function throws(fn, text) {
  try { fn(); return false } catch (error) { return text === undefined || String(error && error.message || error).includes(text) }
}
function yamlScalar(value) {
  if (typeof value === 'string') return "'" + value.replaceAll("'", "''") + "'"
  return String(value)
}
function gateLines(indent, words = legacyGate) {
  return Object.entries(words).map(([key, value]) => indent + key + ': ' + yamlScalar(value))
}
function legacyRow(values = legacySentinelValues, id = 'extra-plan-preset-sync') {
  return [
    '- id: ' + id,
    '  config:',
    '    toolPresentationMode: ' + yamlScalar(values.toolPresentationMode),
    '    gateWords:',
    ...gateLines('      '),
  ].join('\n')
}
// tool-web 行的 fetch 叶由行结构固定为 true，与 settings 行无联动。
function legacyBodyRow(values = legacySentinelValues, words = legacyGate) {
  return [
    '- id: preset-extra-plan',
    '  config:',
    '    id: extra-plan',
    '    name: legacy',
    '    plugins:',
    '      - id: extra-plan',
    '        config:',
    '          plannerModel: ' + yamlScalar(values.plannerModel),
    '          exploreBudget: ' + yamlScalar(values.exploreBudget),
    '          gateWords:',
    ...gateLines('            ', words),
    '      - id: tool-web',
    '        config:',
    '          fetch: true',
    '      - id: tool-presentation',
    '        config:',
    '          mode: ' + yamlScalar(values.toolPresentationMode),
  ].join('\n')
}
const legacyPatch = legacyRow() + '\n' + legacyBodyRow() + '\n'
const duplicateLegacyPatch = legacyRow() + '\n' + legacyRow() + '\n'
const invalidLegacyPatch = legacyBodyRow(legacySentinelValues, { ...legacyGate, routeMain: { __jsExpr: 'must-not-run' } }) + '\n'

function makeEditor(initial = {}) {
  const row = { entry: { options: { id: SETTINGS_ROW_ID, name: 'dsh-extra-plan/settings', config: structuredClone(initial) } }, inherited: {}, override: {} }
  const state = { rows: [row], edits: [] }
  return {
    state,
    configuration: () => state.rows,
    edit: async (entry, change) => {
      const current = state.rows.find((item) => item.entry === entry)
      if (current === undefined) throw new Error('settings entry disappeared')
      const next = change(structuredClone(current.entry.options.config), current.inherited)
      current.entry.options.config = next
      state.edits.push({ id: entry.options.id, config: structuredClone(next) })
    },
  }
}
function persistentRecordsFromPatch(patch) {
  const parsed = typeof patch === 'string' && patch.trim() !== '' ? parsePresetYaml(patch) : []
  return (Array.isArray(parsed) ? parsed : [])
    .filter((row) => row !== null && typeof row === 'object' && typeof row.id === 'string')
    .map((row, index) => {
      const config = row.config !== null && typeof row.config === 'object' ? structuredClone(row.config) : {}
      return { id: row.id, name: typeof row.name === 'string' ? row.name : 'legacy-' + row.id, config, gateWords: config.gateWords === undefined ? null : structuredClone(config.gateWords), plugins: Array.isArray(config.plugins) ? structuredClone(config.plugins) : [], metadata: { persistent: true, position: index } }
    })
}
function makePersistentEditor(initial = {}, patch = '') {
  const store = {
    settings: { id: SETTINGS_ROW_ID, name: 'dsh-extra-plan/settings', config: structuredClone(initial), metadata: { owner: 'dsh-extra-plan-settings' } },
    legacyRows: persistentRecordsFromPatch(patch),
  }
  const globalRow = { entry: { options: { id: SETTINGS_ROW_ID, name: store.settings.name, config: store.settings.config } }, inherited: {}, override: {} }
  const legacyRows = store.legacyRows.map((record) => ({ entry: { options: { id: record.id, name: record.name, config: record.config } }, inherited: {}, override: {} }))
  const allRows = [globalRow, ...legacyRows]
  const state = { rows: allRows, allRows, store, edits: [], rejectedEdits: [] }
  return {
    state,
    configuration: () => state.rows,
    edit: async (entry, change) => {
      const current = state.allRows.find((item) => item.entry === entry)
      if (current === undefined) throw new Error('settings entry disappeared')
      const id = entry.options.id
      if (id !== SETTINGS_ROW_ID) {
        state.rejectedEdits.push({ id })
        throw new Error('legacy entry writes are forbidden: ' + id)
      }
      const next = change(structuredClone(current.entry.options.config), current.inherited)
      current.entry.options.config = structuredClone(next)
      state.store.settings.config = structuredClone(next)
      state.edits.push({ id, config: structuredClone(next) })
    },
  }
}
function inputOptionProbes(base, counters) {
  const options = { ...base }
  for (const name of ['declaredPlugins', 'readPatch', 'legacyState', 'assetPlugins']) Object.defineProperty(options, name, { enumerable: true, get() { counters[name] += 1; throw new Error('input option touched: ' + name) } })
  return options
}
async function applyPlanToEditor(plan, editor) {
  if (plan === null || plan.settings === null) return
  const row = editor.state.allRows === undefined ? editor.state.rows.find((item) => item.entry.options.id === SETTINGS_ROW_ID) : editor.state.allRows.find((item) => item.entry.options.id === SETTINGS_ROW_ID)
  if (row === undefined) throw new Error('settings row missing in fixture')
  await editor.edit(row.entry, (current, inherited) => restateSettingsConfig(current, inherited, plan.settings.values))
}
async function runSync(settingsValues) {
  const editor = makeEditor(settingsValues)
  const counters = { declaredPlugins: 0, readPatch: 0, legacyState: 0, assetPlugins: 0 }
  let applyCount = 0
  const result = await syncPreset(inputOptionProbes({ pathContext: MIGRATION_PATH_CONTEXT, settingsValues, apply: async (plan) => { applyCount += 1; await applyPlanToEditor(plan, editor) } }, counters))
  return { result, editor, applyCount, counters }
}
async function runPersistentSync(settingsValues, patch) {
  const editor = makePersistentEditor(settingsValues, patch)
  const legacyBefore = structuredClone(editor.state.store.legacyRows)
  const counters = { declaredPlugins: 0, readPatch: 0, legacyState: 0, assetPlugins: 0 }
  let applyCount = 0
  const result = await syncPreset(inputOptionProbes({ pathContext: MIGRATION_PATH_CONTEXT, settingsValues, apply: async (plan) => { applyCount += 1; await applyPlanToEditor(plan, editor) } }, counters))
  return { result, editor, applyCount, counters, legacyBefore, legacyAfter: structuredClone(editor.state.store.legacyRows) }
}
function findPluginRow(items, id) {
  for (const row of items || []) {
    if (row !== null && typeof row === 'object' && row.id === id) return row
    if (row !== null && typeof row === 'object' && Array.isArray(row.config)) {
      const nested = findPluginRow(row.config, id)
      if (nested !== undefined) return nested
    }
  }
  return undefined
}
function projectionOf(definition) {
  const plugins = definition === undefined ? [] : definition.plugins
  const web = findPluginRow(plugins, 'tool-web')
  const native = findPluginRow(plugins, 'tool-executor-native')
  const ptc = findPluginRow(plugins, 'tool-executor-ptc')
  const gateRow = findPluginRow(plugins, 'extra-plan')
  // registeredFetch = tool-web 行注册值（主 definition 恒 true、四角色恒 false）：fetch 只由行结构固定，
  // 与 extra-plan 行 config 开关值无联动。
  return { registeredFetch: web?.config?.fetch, native: native !== undefined, ptc: ptc !== undefined, gateWords: gateRow?.config?.gateWords }
}
function currentOnlyOptions(settingsValues, counters) {
  return inputOptionProbes({ settingsValues }, counters)
}

check('M17 当前 mountPresetSync 导出为函数', typeof presetSyncModule.mountPresetSync === 'function')
check('V04 descriptor 十三键顺序与稳定 settings locator', SETTING_DEFINITIONS.length === 13 && descriptorKeys.join('|') === expectedKeys && SETTING_DEFINITIONS.every((item) => item.rowLocator.rowId === SETTINGS_ROW_ID))
{
  const mode = SETTING_DEFINITIONS.find((item) => item.key === 'toolPresentationMode')
  check('B6-16 十三项仅由 scalarType 描述类型并保持生成默认值',
    SETTING_DEFINITIONS.map((item) => item.scalarType).join('|') === 'boolean|boolean|mode|boolean|boolean|string|string|integer|integer|string|string|string|boolean'
    && SETTING_DEFINITIONS.every((item) => !Object.hasOwn(item, 'type') && Object.is(item.defaultValue, DEFAULT_SETTINGS[item.key])))
  check('B6-17/18 投影仍是单项冻结集合且引用同一个 descriptor',
    mode !== undefined && Object.isFrozen(PROJECTION_SETTING_DEFINITIONS)
    && PROJECTION_SETTING_DEFINITIONS.length === 1 && PROJECTION_SETTING_DEFINITIONS[0] === mode)
  check('B6-19 十三项权威定位同时匹配 id、规范名和 config 路径',
    SETTING_DEFINITIONS.every(({ key, rowLocator }) => isDeepStrictEqual(rowLocator, {
      rowId: SETTINGS_ROW_ID, rowName: SETTINGS_ROW_NAME, path: 'config.' + key,
    })))
  check('B6-19 十二项普通模板定位原样，工具模式源只按执行器行身份定位',
    SETTING_DEFINITIONS.filter((item) => item !== mode).every(({ key, sourceLocator }) => isDeepStrictEqual(sourceLocator, {
      rowId: 'extra-plan', path: 'config.' + key,
    })) && isDeepStrictEqual(mode?.sourceLocator, {
      rowIds: [HOST_ROW_IDS.toolPresentationMode.native, HOST_ROW_IDS.toolPresentationMode.ptc], modeByRowId: MODE_BY_ROW_ID,
    }))
}
check('V04 合法 gateWords 恰六键且输入不可变', (() => { const before = structuredClone(gate); const after = validateGateWords(gate); return Object.keys(after).length === 6 && isDeepStrictEqual(gate, before) })())
const definition = assetDefinition()
check('M21 主资产可解析且顶层 plugins 为数组', Array.isArray(definition.plugins))
check('M21 全部角色definition可解析且每份至少3行、前两行为persona/extra-plan', (() => { try { const roles = roleDefinitionsWithPresentation(definition); return roles.length === 4 && roles.every((item) => Array.isArray(item.plugins) && item.plugins.length >= 3 && item.plugins.slice(0, 2).map((row) => row?.id).join('|') === 'persona|extra-plan') } catch { return false } })())
check('M21 缺失角色资产严格失败', throws(() => roleDefinitionOf('__missing-role__'), '未知角色预设'))

const fullCounters = { declaredPlugins: 0, readPatch: 0, legacyState: 0, assetPlugins: 0 }
const fullResolved = resolveUnifiedConfig(currentOnlyOptions(complete, fullCounters))
check('M18 完整当前值只取settings-row且patch为空', isDeepStrictEqual(fullResolved.values, Object.fromEntries(Object.entries(complete).filter(([key]) => key !== 'gateWords'))) && fullResolved.sources.gateWords === 'settings-row' && Object.keys(fullResolved.patch).length === 0 && fullResolved.diagnostics.length === 0 && fullCounters.declaredPlugins === 0 && fullCounters.readPatch === 0 && fullCounters.legacyState === 0)
const partialCounters = { declaredPlugins: 0, readPatch: 0, legacyState: 0, assetPlugins: 0 }
const partialResolved = resolveUnifiedConfig(currentOnlyOptions({ plannerModel: complete.plannerModel }, partialCounters))
check('M20 部分当前值只取新默认不受旧哨兵影响', partialResolved.values.plannerModel === complete.plannerModel && partialResolved.values.toolPresentationMode === frozenDefaults.toolPresentationMode && partialResolved.values.exploreBudget === frozenDefaults.exploreBudget && partialResolved.sources.plannerModel === 'settings-row' && partialResolved.sources.gateWords === 'default' && Object.keys(partialResolved.patch).length === 13 && partialCounters.readPatch === 0 && partialCounters.declaredPlugins === 0)
const emptyCurrentCounters = { declaredPlugins: 0, readPatch: 0, legacyState: 0, assetPlugins: 0 }
const emptyCurrentResolved = resolveUnifiedConfig(currentOnlyOptions({}, emptyCurrentCounters))
check('M20 空当前设置取默认，诊断为空且旧选项 getter 零触达', isDeepStrictEqual(emptyCurrentResolved.values, frozenDefaults) && emptyCurrentResolved.sources.toolPresentationMode === 'default' && emptyCurrentResolved.sources.gateWords === 'default' && emptyCurrentResolved.diagnostics.length === 0 && emptyCurrentCounters.readPatch === 0 && emptyCurrentCounters.declaredPlugins === 0 && emptyCurrentCounters.legacyState === 0)
const ordinaryInvalid = { toolPresentationMode: 'old-mode', plannerModel: 7, exploreBudget: 0, gateWords: structuredClone(gate) }
const ordinaryInvalidBefore = structuredClone(ordinaryInvalid)
const ordinaryInvalidResolved = resolveUnifiedConfig(currentOnlyOptions(ordinaryInvalid, { declaredPlugins: 0, readPatch: 0, legacyState: 0, assetPlugins: 0 }))
check('M20 当前普通非法项只取新默认并生成patch，合法gateWords保留', ordinaryInvalidResolved.values.toolPresentationMode === frozenDefaults.toolPresentationMode && ordinaryInvalidResolved.values.plannerModel === frozenDefaults.plannerModel && ordinaryInvalidResolved.values.exploreBudget === frozenDefaults.exploreBudget && ordinaryInvalidResolved.sources.gateWords === 'settings-row' && isDeepStrictEqual(ordinaryInvalid, ordinaryInvalidBefore) && isDeepStrictEqual(ordinaryInvalidResolved.patch, { ...frozenDefaults }))
const emptyFalse = { ...complete, creativeMode: false, plannerModel: '', plannerPromptSuffix: '', otherAgentModel: '', plannerReasoningEffort: '', otherAgentReasoningEffort: '', gateWords: structuredClone(gate) }
const emptyFalseResolved = resolveUnifiedConfig(currentOnlyOptions(emptyFalse, { declaredPlugins: 0, readPatch: 0, legacyState: 0, assetPlugins: 0 }))
check('M20 合法空串/false不被当作缺失', emptyFalseResolved.values.creativeMode === false && emptyFalseResolved.values.plannerModel === '' && emptyFalseResolved.values.plannerPromptSuffix === '' && emptyFalseResolved.values.otherAgentModel === '' && emptyFalseResolved.values.plannerReasoningEffort === '' && emptyFalseResolved.values.otherAgentReasoningEffort === '' && emptyFalseResolved.sources.plannerModel === 'settings-row' && emptyFalseResolved.sources.plannerReasoningEffort === 'settings-row' && emptyFalseResolved.sources.otherAgentReasoningEffort === 'settings-row')
const legalRepairInput = { ...complete, gateWords: invalidGate }
const legalRepairBefore = structuredClone(legalRepairInput)
const legalRepair = restateSettingsConfig(legalRepairInput, {}, { gateWords: gate })
check('M21 合法显式整组修复允许且不改输入', isDeepStrictEqual(legalRepair.gateWords, gate) && isDeepStrictEqual(legalRepairInput, legalRepairBefore))

const completeWithoutGate = Object.fromEntries(Object.entries(complete).filter(([key]) => key !== 'gateWords'))
const legacySevenGate = { routeDirect: '直接执行', routePlan: '进行pro规划', routeDisagree: '不同意', approvalApprove: '同意执行', approvalReplan: '转交pro规划', purposeRefine: '完善方案', purposeRedo: '重新规划' }
for (const [kind, words] of [
  ['missing-key', (() => { const value = structuredClone(gate); delete value.routeMain; return value })()],
  ['duplicate-value', { ...gate, routePlan: gate.routeMain }],
  ['recommended-suffix', { ...gate, routeMain: gate.routeMain + ' (recommended)' }],
  ['crlf', { ...gate, routeMain: 'direct\r\nline' }],
  ['js-expression', { ...gate, routeMain: { __jsExpr: 'must-not-run' } }],
  ['legacy-seven-keys', legacySevenGate],
]) {
  const invalidCurrent = { ...complete, gateWords: structuredClone(words) }
  const invalidCurrentBefore = structuredClone(invalidCurrent)
  const resolved = resolveUnifiedConfig({ settingsValues: invalidCurrent })
  check('M21 ' + kind + ' resolve回落资产默认：12项保留+patch只补gateWords+诊断可见+输入不变', isDeepStrictEqual(resolved.values, completeWithoutGate) && isDeepStrictEqual(resolved.gateWords, gate) && resolved.sources.gateWords === 'default' && Object.keys(resolved.patch).length === 1 && isDeepStrictEqual(resolved.patch.gateWords, gate) && resolved.diagnostics.length === 1 && String(resolved.diagnostics[0]).includes('gateWords') && isDeepStrictEqual(invalidCurrent, invalidCurrentBefore))

  // 补丁键取仍受管的 creativeMode（默认 false）：验证整组重述后补丁值生效且不引入不受管键。
  const restated = restateSettingsConfig(invalidCurrent, {}, { creativeMode: true })
  check('M21 ' + kind + ' restate回落资产默认且旧键整组删除、输入不变', isDeepStrictEqual(restated, { ...completeWithoutGate, creativeMode: true, gateWords: gate }) && isDeepStrictEqual(invalidCurrent, invalidCurrentBefore))

  const invalidEditor = makeEditor(invalidCurrent)
  const invalidSettingsConfig = invalidEditor.state.rows[0].entry.options.config
  const syncInputBefore = structuredClone(invalidSettingsConfig)
  const syncCounters = { declaredPlugins: 0, readPatch: 0, legacyState: 0, assetPlugins: 0 }
  let applyCount = 0
  let syncError = ''
  try {
    const syncOptions = inputOptionProbes({
      pathContext: MIGRATION_PATH_CONTEXT,
      settingsValues: invalidSettingsConfig,
      apply: async (plan) => {
        applyCount += 1
        await applyPlanToEditor(plan, invalidEditor)
      },
    }, syncCounters)
    await syncPreset(syncOptions)
  } catch (error) {
    syncError = error instanceof Error ? (error.stack || error.message) : String(error)
  }
  const inputUnchanged = isDeepStrictEqual(invalidSettingsConfig, syncInputBefore)
  const editedConfig = invalidEditor.state.edits.length === 1 ? invalidEditor.state.edits[0].config : undefined
  const syncExpected = { syncError: '', applyCount: 1, editedConfig: { ...completeWithoutGate, gateWords: gate }, syncCounters: { declaredPlugins: 0, readPatch: 0, legacyState: 0, assetPlugins: 0 } }
  const syncActual = { syncError, applyCount, editedConfig, syncCounters }
  check('M21 ' + kind + ' sync按同口径补齐落盘：单次edit当前行、六键默认且旧键全删、无错误', syncError === '' && applyCount === 1 && isDeepStrictEqual(editedConfig, { ...completeWithoutGate, gateWords: gate }) && Object.values(syncCounters).every((value) => value === 0), syncExpected, syncActual)
  check('M21 ' + kind + ' sync写盘不改输入对象、传入参数getter零触达', inputUnchanged && Object.values(syncCounters).every((value) => value === 0))
}
const completeRun = await runSync(complete)
check('M20 完整当前值sync idle且真实editor零edit', completeRun.result.action === 'idle' && completeRun.applyCount === 0 && completeRun.editor.state.edits.length === 0 && Object.values(completeRun.counters).every((value) => value === 0))
const partialRun = await runSync({ plannerModel: complete.plannerModel })
check('M22 部分当前值只补新默认且单次edit当前settings行', partialRun.result.action === 'written' && partialRun.applyCount === 1 && partialRun.editor.state.edits.length === 1 && partialRun.editor.state.edits[0].id === SETTINGS_ROW_ID && Object.keys(partialRun.editor.state.edits[0].config).filter((key) => key !== 'gateWords').length === 13 && partialRun.editor.state.edits[0].config.gateWords !== undefined && Object.values(partialRun.counters).every((value) => value === 0))
const oldTimeoutMissing = { ...complete }
delete oldTimeoutMissing.modelProbeTimeoutSeconds
const oldTimeoutRun = await runSync(oldTimeoutMissing)
const timeoutRepaired = oldTimeoutRun.editor.state.edits[0]?.config
const oldTimeoutAgain = await runSync(timeoutRepaired ?? oldTimeoutMissing)
check('M22 旧行仅缺超时时长时一次补 3，原值保留且再次零写', oldTimeoutRun.editor.state.edits.length === 1 && isDeepStrictEqual(timeoutRepaired, { ...complete, modelProbeTimeoutSeconds: 3 }) && oldTimeoutAgain.editor.state.edits.length === 0)
const emptyCurrentRun = await runSync({})
check('M22 当前设置为空时只写一次新默认', emptyCurrentRun.result.action === 'written' && emptyCurrentRun.editor.state.edits.length === 1 && isDeepStrictEqual(emptyCurrentRun.editor.state.edits[0].config, defaultGlobalAfter()) && Object.values(emptyCurrentRun.counters).every((value) => value === 0))
const projectionAuthority = { toolPresentationMode: 'ptc', gateWords: structuredClone(gate) }
const projectionRun = await syncPreset({ settingsValues: projectionAuthority })
const projection = projectionOf(projectionRun.plan?.definition)
check('M21 当前主definition投影：tool-web行fetch恒true（行结构固定、无覆写）', projectionRun.action === 'written' && projection.registeredFetch === true && projection.native === false && projection.ptc === true && isDeepStrictEqual(projection.gateWords, gate))
check('M21 当前角色definition投影：tool-web行fetch恒false且角色无extra-plan开关覆盖', (() => { try { return roleDefinitionsWithPresentation(projectionRun.plan.definition).every((item) => { const p = projectionOf(item); return p.registeredFetch === false && p.native === false && p.ptc === true && isDeepStrictEqual(p.gateWords, gate) }) } catch { return false } })())

try {
  for (const [caseName, settingsValues, patch, expectedEditCount, expected] of [
    ['complete-current-old', complete, legacyPatch, 0, complete],
    ['partial-current-old', { plannerModel: complete.plannerModel }, legacyPatch, 1, { ...defaultGlobalAfter(), plannerModel: complete.plannerModel }],
    ['only-old-input', {}, legacyPatch, 1, defaultGlobalAfter()],
    ['duplicate-old-input', {}, duplicateLegacyPatch, 1, defaultGlobalAfter()],
    ['invalid-old-input', {}, invalidLegacyPatch, 1, defaultGlobalAfter()],
    ['complete-current-no-old', complete, '', 0, complete],
  ]) {
    try {
      const run = await runPersistentSync(settingsValues, patch)
      const actual = run.editor.state.store.settings.config
      const editedIds = run.editor.state.edits.map((edit) => edit.id)
      const legacyRows = run.editor.state.store.legacyRows
      const configTreeOk = run.editor.state.rows === run.editor.state.allRows && run.editor.state.rows.slice(1).map((row) => row.entry.options.id).join('|') === legacyRows.map((row) => row.id).join('|')
      const exact = isDeepStrictEqual(actual, expected)
      const oldUntouched = isDeepStrictEqual(run.legacyBefore, run.legacyAfter)
      output.structured('K03', { case: caseName, expectedGlobalAfter: expected, actualGlobalAfter: actual, editCount: run.editor.state.edits.length, expectedEditCount, editedIds, oldUntouched, retiredTouches: run.counters }, { case: caseName, editCount: run.editor.state.edits.length, expectedEditCount, editedIds, oldUntouched, deepEqual: exact }, { failure: !exact })
      check('M22 ' + caseName + ' 全局12+6独立期望deep-equal', exact)
      check('M22 ' + caseName + ' edit次数/目标仅当前settings行', run.editor.state.edits.length === expectedEditCount && editedIds.every((id) => id === SETTINGS_ROW_ID) && run.applyCount === expectedEditCount)
      check('M22 ' + caseName + ' 旧行原始store前后deep-equal且fixture树准确', oldUntouched && configTreeOk && run.editor.state.rejectedEdits.length === 0 && Object.values(run.counters).every((value) => value === 0))
    } catch (error) {
      const detail = error instanceof Error ? (error.stack || error.message) : String(error)
      check('M22 ' + caseName + ' 持久化用例不应抛异常', false, '不抛异常', detail)
      output.structured('K03', { case: caseName, error: detail }, { case: caseName, error: detail }, { failure: true })
    }
  }
  const captured = captureRowSettings('- id: dsh-extra-plan-settings\n  name: dsh-extra-plan/settings\n  config:\n    plannerModel: x\n', SETTING_DEFINITIONS)
  check('M23 当前唯一行缺项可识别rowPresent=true且不猜旧行', captured.rowPresent === true && captured.states.plannerModel === 'captured' && captured.states.exploreBudget === 'missing' && captured.states.toolPresentationMode === 'missing')
} finally {
  try {
    migrationFixture.cleanup()
  } finally {
    output.summary(pass, fail)
  }
}
process.exit(fail === 0 ? 0 : 1)
