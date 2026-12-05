// 预设核对组件：读取生成 definition，直接挂载官方 AgentPreset adapter。
// 当前规范配置唯一来源为 settings 行（id=dsh-extra-plan-settings，name=dsh-extra-plan/settings）；普通缺项只取新默认。
// gateWords 与普通项同口径：缺失或显式对象非法时先以内存默认值装配，启用后可补写；资产本身坏才严格抛错。
// 历史配置 ID 不读取、不迁移、不回退；profile 写入仍一律经 configEditor.edit。
// definition 的 group/isolate/!!js 原文交给官方 adapter，不能提前求值或复制 registry。

import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname, isAbsolute } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { createPathContext, resolveHostPath, resolveWorkspacePath, validateReadTarget } from './path-policy.js'
import {
  HOST_ROW_IDS,
  PROJECTION_SETTING_DEFINITIONS,
  SETTINGS_ROW_ID,
  SETTING_DEFINITIONS,
  createDefaultSettings,
  findPluginsRow,
  normalizeSettingValue,
  validateSettingValue,
} from './preset-settings.js'
import {
  GATE_WORDS_GROUP_DEFINITION,
  validateGateWords,
} from './gate-words.js'
import { parsePresetYaml, resolveSetting, EXECUTOR_TOOL_NAME_PREFIX } from './preset-settings.js'
import { ROLE_IDS } from './role-contract.js'

const officialAgentPresetByAnchor = new Map()
function errorWithCause(message, cause) {
  const error = new Error(message)
  error.cause = cause
  return error
}

function assertInstallAnchor(installAnchor) {
  if (typeof installAnchor !== 'string' || installAnchor.trim() === '' || !isAbsolute(installAnchor) || installAnchor.split(/[\\/]/).pop() !== 'package.json') {
    throw new Error('extra-plan: installAnchor 必须是绝对 dsh 应用 package.json 文件')
  }
  if (!existsSync(installAnchor)) throw new Error('extra-plan: installAnchor 不存在：' + installAnchor)
  let manifest
  try {
    manifest = JSON.parse(readFileSync(installAnchor, 'utf8'))
  } catch (cause) {
    throw errorWithCause('extra-plan: installAnchor manifest 无法读取：' + installAnchor, cause)
  }
  if (manifest === null || typeof manifest !== 'object' || manifest.name !== '@deepseek-ai/dsh') {
    throw new Error('extra-plan: installAnchor 不是 @deepseek-ai/dsh 应用 package.json：' + installAnchor)
  }
  return installAnchor
}

function loadOfficialAgentPreset(installAnchor) {
  const cached = officialAgentPresetByAnchor.get(installAnchor)
  if (cached !== undefined) return cached
  try {
    const anchor = assertInstallAnchor(installAnchor)
    const officialRequire = createRequire(anchor)
    const loaded = officialRequire('@deepseek-ai/dsh-agent-preset')
    const adapter = loaded !== null && typeof loaded === 'object' && loaded.default !== undefined ? loaded.default : loaded
    if (adapter === null || adapter === undefined) throw new Error('@deepseek-ai/dsh-agent-preset 导出为空')
    officialAgentPresetByAnchor.set(anchor, adapter)
    return adapter
  } catch (cause) {
    throw errorWithCause('extra-plan: @deepseek-ai/dsh-agent-preset 官方 adapter 不可用（installAnchor=' + String(installAnchor) + '）', cause)
  }
}

const PRESET_ID = 'extra-plan'
export const CORE_FILES = ['preset.yml', 'agent.cordis.yml']
/** 生成 definition 顶层的 17 条 agent plugin 行。 */


const HERE = dirname(fileURLToPath(import.meta.url))
export const ASSET_DIR = join(HERE, '..', 'assets', 'presets', PRESET_ID)
export const ASSET_DEFINITION_FILE = join(ASSET_DIR, 'preset-definition.generated.yml')
/** 角色预设固定顺序（order 101..104），与生成器 ROLE_IDS 同源同序：主在前、角色在后。 */
export { ROLE_IDS }
export const ROLE_DEFINITION_FILES = Object.freeze(ROLE_IDS.map((roleId) => join(ASSET_DIR, 'preset-definition-' + roleId + '.generated.yml')))
/** 角色 definition 里固定前两行：dsh-persona 与 dsh-extra-plan。 */
export const ROLE_DEFINITION_LEADING_ROW_IDS = Object.freeze(['persona', 'extra-plan'])

const ASSET_CAPABILITY = 'dsh-extra-plan-assets'
const ASSET_RESOURCE_CONTEXT = createPathContext({
  hostCapabilities: [{
    name: ASSET_CAPABILITY,
    path: ASSET_DIR,
    type: 'directory',
    access: 'read',
    purpose: ASSET_CAPABILITY,
  }],
})

function assetReadTarget(filePath) {
  const candidate = resolveHostPath(ASSET_RESOURCE_CONTEXT, filePath, {
    capability: ASSET_CAPABILITY,
    purpose: ASSET_CAPABILITY,
  })
  return validateReadTarget(ASSET_RESOURCE_CONTEXT, candidate, { expectedType: 'file' }).path
}

function readAssetBytes(filePath, label) {
  try {
    return readFileSync(assetReadTarget(filePath))
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'TARGET_MISSING') {
      throw new Error(label + ' 缺失：' + filePath)
    }
    throw error
  }
}

function resourceReadTarget(filePath, options = {}) {
  const context = options.pathContext
  if (context === undefined || context === null) throw new Error('extra-plan: 自定义资源读取缺少 pathContext')
  const kind = options.kind
  const pathOptions = {
    ...(options.capability === undefined ? {} : { capability: options.capability }),
    purpose: options.purpose === undefined ? 'preset-resource' : options.purpose,
  }
  const candidate = kind === 'host'
    ? resolveHostPath(context, filePath, pathOptions)
    : kind === 'workspace'
      ? resolveWorkspacePath(context, filePath, pathOptions)
      : (() => { throw new Error('extra-plan: 自定义资源 kind 必须为 workspace 或 host') })()
  return validateReadTarget(context, candidate, { expectedType: 'file' }).path
}

function readResourceBytes(filePath, options = {}) {
  try {
    return readFileSync(resourceReadTarget(filePath, options))
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'TARGET_MISSING') return null
    throw error
  }
}

export function contentHash(dir, options = {}) {
  const h = createHash('sha256')
  for (const file of CORE_FILES) {
    const filePath = join(dir, file)
    const bytes = dir === ASSET_DIR && options.pathContext === undefined && options.kind === undefined
      ? (() => {
          try { return readFileSync(assetReadTarget(filePath)) }
          catch (error) {
            if (error !== null && typeof error === 'object' && error.code === 'TARGET_MISSING') return null
            throw error
          }
        })()
      : readResourceBytes(filePath, options)
    if (bytes === null) return null
    h.update(bytes)
  }
  return h.digest('hex')
}

/** 单一深度优先遍历来源：按当前数组顺序展开 group.config 子行。 */
export function pluginRows(plugins) {
  const rows = []
  const visit = (items) => {
    if (!Array.isArray(items)) return
    for (const row of items) {
      if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
      rows.push(row)
      if (Array.isArray(row.config)) visit(row.config)
    }
  }
  visit(plugins)
  return rows
}

export function pluginRowIds(plugins) {
  return pluginRows(plugins).filter((row) => typeof row.id === 'string' && row.id !== '').map((row) => row.id)
}



function plainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}











export function effectiveRowConfig(row) {
  if (row === null || typeof row !== 'object') return null
  const layers = []
  if (plainObject(row.inherited)) layers.push(row.inherited)
  const own = row.entry !== undefined && row.entry.options !== undefined ? row.entry.options.config : undefined
  if (plainObject(own)) layers.push(own)
  if (plainObject(row.override)) {
    if (plainObject(row.override.config)) layers.push(row.override.config)
    else layers.push(row.override)
  }
  return layers.length === 0 ? null : Object.assign({}, ...layers)
}




function validDefinitionValue(definition, value) {
  return validateSettingValue(definition, value)
}









/**
 * 统一解析当前 settings 行；缺失或非法普通项只取新默认。
 * gateWords 与普通项同口径：整个属性缺失或显式对象非法都回落当前资产默认（agent.cordis.yml 当前值），
 * 并写入 patch 补齐——非法对象被整组替换，旧键随本次写盘删除。
 * 资产自身损坏（缺 gateWords 行/资产值非法）仍由 assetDefinition/readDefinitionGateWords 严格抛错，不吞代码缺陷。
 */
export function resolveUnifiedConfig(options = {}) {
  const input = options !== null && typeof options === 'object' ? options : {}
  const defaults = createDefaultSettings()
  const authority = plainObject(input.settingsValues) ? input.settingsValues : {}
  const authorityHasGateWords = Object.prototype.hasOwnProperty.call(authority, 'gateWords')
  const diagnostics = []
  let capturedGateWords
  if (authorityHasGateWords) {
    try { capturedGateWords = validateGateWords(authority.gateWords) }
    catch (error) { diagnostics.push('gateWords-invalid-fallback-default:' + String(error && error.message || error)) }
  }
  const values = {}
  const sources = {}
  const patch = {}
  for (const definition of SETTING_DEFINITIONS) {
    const key = definition.key
    const captured = validDefinitionValue(definition, authority[key])
    if (captured) {
      values[key] = normalizeSettingValue(definition, authority[key])
      sources[key] = 'settings-row'
    } else {
      values[key] = defaults[key]
      sources[key] = 'default'
      patch[key] = values[key]
    }
  }
  const gateWords = capturedGateWords === undefined
    ? readDefinitionGateWords(assetDefinition())
    : capturedGateWords
  sources.gateWords = capturedGateWords === undefined ? 'default' : 'settings-row'
  if (capturedGateWords === undefined) patch.gateWords = gateWords
  return { values, defaults, sources, patch, gateWords, authority, diagnostics }
}

export function restateSettingsConfig(current, inherited, patch = {}, localConfig) {
  const currentConfig = publicConfigOf(current)
  const inheritedConfig = publicConfigOf(inherited)
  const source = { ...inheritedConfig, ...currentConfig }
  // 纯重述调用可传已知本地配置为首参；持久化调用必须显式区分 Loader 与本地覆写。
  const own = localConfig === undefined ? currentConfig : localConfig
  const hasGatePatch = Object.prototype.hasOwnProperty.call(patch, 'gateWords')
  const validatedPatch = {}
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'gateWords') validatedPatch.gateWords = validateGateWords(value)
    else {
      const definition = SETTING_DEFINITIONS.find((item) => item.key === key)
      if (definition === undefined || !validDefinitionValue(definition, value)) throw new Error('非法全局配置：' + key)
      validatedPatch[key] = normalizeSettingValue(definition, value)
    }
  }
  // 只保留当前行自有的非管理字段；继承层陌生字段不物化到 override。
  const next = Object.fromEntries(Object.entries(own).filter(([key]) =>
    key !== 'gateWords' && !SETTING_DEFINITIONS.some((definition) => definition.key === key),
  ))
  for (const definition of SETTING_DEFINITIONS) {
    const key = definition.key
    if (validDefinitionValue(definition, source[key])) next[key] = normalizeSettingValue(definition, source[key])
  }
  if (hasGatePatch) next.gateWords = validatedPatch.gateWords
  else if (Object.prototype.hasOwnProperty.call(source, 'gateWords')) {
    // 与 resolveUnifiedConfig 同口径：持久值非法时回落当前资产默认，旧键随本次整组重述删除；
    // 资产自身损坏仍抛错（代码缺陷不静默）。
    try { next.gateWords = validateGateWords(source.gateWords) }
    catch { next.gateWords = readDefinitionGateWords(assetDefinition()) }
  }
  for (const [key, value] of Object.entries(validatedPatch)) {
    if (key !== 'gateWords') next[key] = value
  }
  return next
}

function assertPresetDefinition(definition, label = 'preset definition') {
  if (!plainObject(definition)) throw new Error(label + ' 必须是对象')
  if (definition.id !== PRESET_ID) throw new Error(label + ' id 必须为 ' + PRESET_ID)
  if (typeof definition.name !== 'string' || definition.name === '') throw new Error(label + ' name 非法')
  if (typeof definition.description !== 'string' || definition.description === '') throw new Error(label + ' description 非法')
  if (!Number.isInteger(definition.order)) throw new Error(label + ' order 非法')
  if (!Array.isArray(definition.plugins) || definition.plugins.length !== 17) throw new Error(label + ' plugins 顶层必须为 17 条')
  if (definition.plugins.some((row) => !plainObject(row) || row.insert !== undefined)) throw new Error(label + ' 不得包含 Loader insert wrapper')
  const groups = definition.plugins.filter((row) => row.group === true)
  if (groups.length !== 3) throw new Error(label + ' 必须包含三个 group')
  for (const group of groups) {
    if (!plainObject(group.isolate) || Object.values(group.isolate).some((value) => value !== true)) throw new Error(label + ' isolate 必须全部为 true')
  }
  requireExecutorRow(definition.plugins, label + ' ' + definition.id)
  return definition
}

export function parsePresetDefinition(text) {
  return assertPresetDefinition(parsePresetYaml(text))
}

// 资产构建期生成、运行期不可变；缓存对象视为只读，所有变异方均先 structuredClone。
let cachedAsset = null

export function assetDefinition() {
  if (cachedAsset !== null) return cachedAsset
  const parsed = parsePresetDefinition(readAssetBytes(ASSET_DEFINITION_FILE, '预设 definition').toString('utf8'))
  cachedAsset = parsed
  return cachedAsset
}

/** 角色 definition 校验：不套用主预设的 17 条/三组契约，只固定 id/name/description/order 与前两行。 */
function assertRoleDefinition(definition, roleId, label) {
  if (!plainObject(definition)) throw new Error(label + ' 必须是对象')
  if (definition.id !== roleId) throw new Error(label + ' id 必须为 ' + roleId)
  if (typeof definition.name !== 'string' || definition.name === '') throw new Error(label + ' name 非法')
  if (typeof definition.description !== 'string' || definition.description === '') throw new Error(label + ' description 非法')
  if (!Number.isInteger(definition.order)) throw new Error(label + ' order 非法')
  if (!Array.isArray(definition.plugins) || definition.plugins.length < 3) throw new Error(label + ' plugins 至少 3 行')
  if (definition.plugins.some((row) => !plainObject(row) || row.insert !== undefined)) throw new Error(label + ' 不得包含 Loader insert wrapper')
  const leading = definition.plugins.slice(0, 2).map((row) => row.id)
  if (JSON.stringify(leading) !== JSON.stringify(ROLE_DEFINITION_LEADING_ROW_IDS)) throw new Error(label + ' 首两行必须为 persona 与 extra-plan')
  if (definition.plugins[0].name !== '@deepseek-ai/dsh-persona' || definition.plugins[1].name !== 'dsh-extra-plan') throw new Error(label + ' 首两行 name 不符')
  return definition
}

export function roleDefinitionOf(roleId) {
  const index = ROLE_IDS.indexOf(roleId)
  if (index === -1) throw new Error('未知角色预设：' + roleId)
  const file = ROLE_DEFINITION_FILES[index]
  return assertRoleDefinition(parsePresetYaml(readAssetBytes(file, '角色 definition').toString('utf8')), roleId, '角色 definition ' + roleId)
}

/** 注册顺序：主 definition 在前，4 个角色 definition 按 order 101..104 在后。 */
export function assetDefinitions() {
  return [assetDefinition(), ...ROLE_IDS.map((roleId) => roleDefinitionOf(roleId))]
}

/** 按展开后的实际行计数；用同一规则检查主、角色及最终装配。 */
function requireExecutorRow(plugins, label) {
  const { native, ptc } = HOST_ROW_IDS.toolPresentationMode
  const rows = pluginRows(plugins)
  const nativeRows = rows.filter((row) => row.id === native)
  const ptcRows = rows.filter((row) => row.id === ptc)
  const count = nativeRows.length + ptcRows.length
  if (count !== 1) {
    throw new Error(label + ' 必须恰有一条执行器行：实际 ' + count + '（native=' + nativeRows.length + '，ptc=' + ptcRows.length + '）')
  }
  return nativeRows[0] ?? ptcRows[0]
}

/** 角色沿用主 definition 的执行器；推断或投影失败时回到生成物，装配前仍检查每份 definition。 */
export function roleDefinitionsWithPresentation(mainDefinition) {
  const definitions = assetDefinitions().slice(1)
  let mode
  try {
    const row = requireExecutorRow(mainDefinition?.plugins, PRESET_ID)
    mode = row.id === HOST_ROW_IDS.toolPresentationMode.native ? 'native' : 'ptc'
  } catch {
    return definitions
  }
  return definitions.map((definition) => {
    try {
      const next = structuredClone(definition)
      projectHostRow(next.plugins, 'toolPresentationMode', mode, next.id)
      return next
    } catch {
      return definition
    }
  })
}

export function readDefinitionGateWords(definition = assetDefinition()) {
  const row = findPluginsRow(definition.plugins, GATE_WORDS_GROUP_DEFINITION.rowId)
  if (row === null || !plainObject(row.config)) throw new Error('definition 缺少 gateWords 行')
  return validateGateWords(row.config.gateWords)
}

/** 投影只改执行器行的 id/name，不携带 config；gateWords 仍独立处理。 */
function projectHostRow(plugins, key, value, label) {
  if (key !== 'toolPresentationMode') return
  const setting = PROJECTION_SETTING_DEFINITIONS.find((item) => item.key === key)
  if (setting === undefined || !validateSettingValue(setting, value)) return
  const row = requireExecutorRow(plugins, label)
  row.id = HOST_ROW_IDS.toolPresentationMode[value]
  row.name = EXECUTOR_TOOL_NAME_PREFIX + value
  delete row.config
}

function cloneDefinitionWithProjection(definition, projection = {}) {
  const next = structuredClone(definition)
  for (const [key, value] of Object.entries(projection)) {
    projectHostRow(next.plugins, key, value, next.id)
  }
  if (projection.gateWords !== undefined && projection.gateWords !== null) {
    const row = findPluginsRow(next.plugins, GATE_WORDS_GROUP_DEFINITION.rowId)
    if (row === null || !plainObject(row.config)) throw new Error('definition 缺少 extra-plan gateWords 行')
    row.config.gateWords = validateGateWords(projection.gateWords)
  }
  return next
}

export function definitionWithProjection(projection = {}) {
  return cloneDefinitionWithProjection(assetDefinition(), projection)
}

function publicConfigOf(value) {
  if (value !== null && typeof value === 'object' && value.entry !== undefined) return effectiveRowConfig(value) || {}
  return plainObject(value) ? value : {}
}



function assertTemplateGateWords(text) {
  const captured = resolveSetting(parsePresetYaml(text), GATE_WORDS_GROUP_DEFINITION, { aliases: false })
  if (captured.kind !== 'ok') throw new Error('extra-plan: 厂商模板 gateWords ' + captured.kind)
  return validateGateWords(captured.value)
}



/** 计算当前 settings 行补齐与官方 definition；不读取历史声明或原始 patch。 */
export async function syncPreset(options = {}) {
  const templateFile = join(ASSET_DIR, 'agent.cordis.yml')
  const templateText = readAssetBytes(templateFile, '预设模板').toString('utf8')
  assertTemplateGateWords(templateText)
  readAssetBytes(join(ASSET_DIR, 'preset.yml'), '预设资产')
  const definition = assetDefinition()
  const resolved = resolveUnifiedConfig({ settingsValues: options.settingsValues })
  const settingsPatch = resolved.patch
  if (Object.keys(settingsPatch).length === 0) {
    // 不构造废弃投影；仍使用与写回分支相同的执行器检查。
    requireExecutorRow(definition.plugins, definition.id)
    const gateRow = findPluginsRow(definition.plugins, GATE_WORDS_GROUP_DEFINITION.rowId)
    if (gateRow === null || !plainObject(gateRow.config)) throw new Error('definition 缺少 extra-plan gateWords 行')
    return { action: 'idle' }
  }
  const planned = {
    settings: { values: settingsPatch, diagnostics: resolved.diagnostics },
    definition: cloneDefinitionWithProjection(definition, {
      toolPresentationMode: resolved.values.toolPresentationMode,
      gateWords: resolved.gateWords,
    }),
    diagnostics: resolved.diagnostics,
  }
  if (typeof options.apply === 'function') await options.apply(planned, { action: 'written' })
  return { action: 'written', plan: planned }
}

function findSettingsRow(rows) {
  const matches = rows.filter((item) => item?.entry?.options?.id === SETTINGS_ROW_ID)
  return matches.length === 1 && matches[0].entry.options.name === 'dsh-extra-plan/settings' ? matches[0] : undefined
}

function activeSettingsRow(rows) {
  const row = Array.isArray(rows) ? findSettingsRow(rows) : undefined
  if (row === undefined || row.disabled === true || row.entry.disabled === true || row.entry.options.disabled === true) return undefined
  return row
}

export async function editSettingsConfig(editor, entry, patch) {
  await editor.edit(entry, (current, inherited) => {
    // 宿主已在写锁内重载。current 是 Loader 值；首次覆写时它可能全来自继承层。
    const row = activeSettingsRow(editor.configuration())
    if (row === undefined || row.entry !== entry || !plainObject(row.override)) {
      throw new Error('无法确定唯一全局管理行的本地覆写：' + SETTINGS_ROW_ID)
    }
    return restateSettingsConfig(current, inherited, patch, row.override)
  })
}

const SKIP_BACKFILL = Symbol('skip settings backfill before write')

async function backfillSettings(editor, isActive) {
  if (!isActive() || typeof editor?.configuration !== 'function' || typeof editor.edit !== 'function') return 'skipped'
  const row = activeSettingsRow(editor.configuration())
  if (row === undefined || !plainObject(row.override)) return 'skipped'
  const { entry } = row
  const { action } = await syncPreset({ settingsValues: effectiveRowConfig(row) })
  if (action === 'idle' || !isActive()) return 'skipped'
  try {
    await editor.edit(entry, (current, inherited) => {
      // 此回调运行在宿主写锁与重载之后；不能沿用锁外的补丁或本地字段。
      if (!isActive()) throw SKIP_BACKFILL
      const latest = activeSettingsRow(editor.configuration())
      if (latest === undefined || latest.entry !== entry || !plainObject(latest.override)) throw SKIP_BACKFILL
      const { patch } = resolveUnifiedConfig({ settingsValues: { ...publicConfigOf(inherited), ...publicConfigOf(current) } })
      // 返回原配置仍会让 ConfigEditor 写文件，只有在变更回调内取消才是零写。
      if (Object.keys(patch).length === 0) throw SKIP_BACKFILL
      return restateSettingsConfig(current, inherited, patch, latest.override)
    })
    return 'saved'
  } catch (error) {
    if (error !== SKIP_BACKFILL) throw error
    return 'skipped'
  }
}

function trustedProfileContextOf(ctx) {
  const direct = ctx !== null && typeof ctx === 'object' ? ctx.profileContext : undefined
  if (direct !== undefined) return direct
  if (ctx !== null && typeof ctx === 'object' && typeof ctx.get === 'function') {
    try { return ctx.get('profileContext') } catch { return undefined }
  }
  return undefined
}



function settingsValuesFromRows(rows) {
  const row = findSettingsRow(rows)
  return row === undefined ? undefined : effectiveRowConfig(row)
}



/** 幂等落定路径的 definition：只按当前 settings 行值解析投影。 */
function projectedAssetDefinition(settingsValues) {
  const resolved = resolveUnifiedConfig({ settingsValues })
  return cloneDefinitionWithProjection(assetDefinition(), {
    toolPresentationMode: resolved.values.toolPresentationMode,
    gateWords: resolved.gateWords,
  })
}

function structuralValue(value, seen = new Set()) {
  if (value === null || typeof value !== 'object') return typeof value === 'function' ? '[function]' : value
  if (seen.has(value)) return '[cycle]'
  seen.add(value)
  if (Array.isArray(value)) return value.map((item) => structuralValue(item, seen))
  const out = {}
  for (const key of Object.keys(value).sort()) {
    if (key === 'fiber' || key === 'entry') continue
    out[key] = structuralValue(value[key], seen)
  }
  return out
}

function rowStructureRecord(row) {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) return undefined
  const entry = row.entry !== null && typeof row.entry === 'object' && row.entry.options !== null && typeof row.entry.options === 'object'
    ? row.entry.options
    : undefined
  const id = entry !== undefined && typeof entry.id === 'string'
    ? entry.id
    : typeof row.id === 'string' ? row.id : row.override !== null && typeof row.override === 'object' && typeof row.override.id === 'string' ? row.override.id : ''
  if (id === SETTINGS_ROW_ID) return undefined
  const config = entry !== undefined && Object.prototype.hasOwnProperty.call(entry, 'config')
    ? entry.config
    : Object.prototype.hasOwnProperty.call(row, 'config') ? row.config : row.override !== null && typeof row.override === 'object' ? row.override.config : undefined
  return {
    id,
    name: entry !== undefined && typeof entry.name === 'string' ? entry.name : typeof row.name === 'string' ? row.name : '',
    disabled: row.disabled === true || (entry !== undefined && entry.disabled === true),
    config: structuralValue(config),
    override: structuralValue(row.override),
  }
}

/** 兼容保留非 settings 结构指纹；不再用于决定预设挂载或释放。 */
export function structuralFingerprint(rows) {
  const records = []
  const visit = (items) => {
    if (!Array.isArray(items)) return
    for (const row of items) {
      if (row === null || typeof row !== 'object' || Array.isArray(row)) continue
      const record = rowStructureRecord(row)
      if (record === undefined) continue
      records.push(record)
      const entry = row.entry !== null && typeof row.entry === 'object' && row.entry.options !== null && typeof row.entry.options === 'object'
        ? row.entry.options
        : undefined
      const nested = entry !== undefined && Array.isArray(entry.config) ? entry.config : Array.isArray(row.config) ? row.config : undefined
      if (nested !== undefined) visit(nested)
    }
  }
  visit(rows)
  return JSON.stringify({ rows: records })
}

function installAnchorOf(ctx, options) {
  const profileContext = trustedProfileContextOf(ctx)
  return profileContext !== undefined ? profileContext.installAnchor : options.installAnchor
}

export function mountPresetSync(ctx, options = {}) {
  const child = ctx
  const installAnchor = installAnchorOf(child, options)
  const onSettledSettings = typeof options.onSettledSettings === 'function' ? options.onSettledSettings : undefined
  const onSettledError = typeof options.onSettledError === 'function' ? options.onSettledError : undefined
  const onAdapterError = typeof options.onAdapterError === 'function' ? options.onAdapterError : undefined
  let active = true
  let disposed = false
  // 持有五个句柄只代表本 owner 的登记尝试已完成，不代表宿主验证了所有预设。
  let adapterFibers = []
  let registrationStarted = false
  let pendingMount
  let settledQueue = Promise.resolve()
  let pendingBackfill
  const disposeFiber = async (fiber) => {
    if (fiber !== undefined && fiber !== null && typeof fiber.dispose === 'function') return fiber.dispose()
    return undefined
  }
  const reportSettledError = async (error, snapshot) => {
    try {
      if (onSettledError !== undefined) await onSettledError(error, snapshot)
      else console.warn('[dsh-extra-plan] settled settings callback failed（不阻断 adapter）：' + (error instanceof Error ? error.message : String(error)))
    } catch (reportError) {
      console.warn('[dsh-extra-plan] settled settings error reporter failed：' + (reportError instanceof Error ? reportError.message : String(reportError)))
    }
  }
  const reportAdapterError = (error, phase) => {
    const diagnostic = { phase, message: error instanceof Error ? error.message : String(error) }
    try {
      if (onAdapterError !== undefined) onAdapterError(diagnostic)
      else console.warn('[dsh-extra-plan] adapter diagnostic phase=' + phase + '：' + diagnostic.message)
    } catch (reportError) {
      console.warn('[dsh-extra-plan] adapter diagnostic reporter failed：' + (reportError instanceof Error ? reportError.message : String(reportError)))
    }
  }
  const readRows = () => {
    const editor = child.configEditor
    return typeof editor?.configuration === 'function' ? editor.configuration() : []
  }
  const onBundleOperation = (operation) => {
    if (!active || pendingBackfill !== undefined || operation?.target !== 'dsh-extra-plan' ||
        operation.phase !== 'settled' || operation.stage !== 'enable' || operation.enabled !== true ||
        operation.application !== 'applied' || (operation.reason !== 'bundle' && operation.reason !== 'install')) return
    const started = performance.now()
    // 官方通知已在管理器交易和文件锁之后；补写独立运行，不能让监听器或卸载跟着等。
    pendingBackfill = Promise.resolve().then(async () => {
      let status = 'skipped'
      try {
        if (active) status = await backfillSettings(child.configEditor, () => active)
      } catch {
        status = 'failed'
      }
      const message = '[dsh-extra-plan] settings backfill status=' + status + ' elapsedMs=' + Math.round(performance.now() - started)
      if (status === 'failed') console.warn(message)
      else console.info(message)
    }).finally(() => { pendingBackfill = undefined })
  }
  const snapshotOf = (rows) => {
    const resolved = resolveUnifiedConfig({
      settingsValues: settingsValuesFromRows(rows),
    })
    return {
      values: { ...resolved.values },
      gateWords: structuredClone(resolved.gateWords),
    }
  }
  const enqueueSettled = (snapshot, snapshotError) => {
    const work = settledQueue.then(async () => {
      if (!active) return
      if (snapshotError !== undefined) return reportSettledError(snapshotError, undefined)
      try {
        await onSettledSettings(structuredClone(snapshot))
      } catch (error) {
        await reportSettledError(error, snapshot)
      }
    })
    settledQueue = work.catch(() => undefined)
    return work
  }
  const settledSettingsUpdate = (rows) => {
    if (onSettledSettings === undefined) return
    let snapshot
    try {
      snapshot = snapshotOf(rows)
    } catch (error) {
      return enqueueSettled(undefined, error)
    }
    return enqueueSettled(snapshot)
  }
  const disposeAdapterFibers = async (fibers) => {
    let failed = false
    let firstError
    for (let index = fibers.length - 1; index >= 0; index -= 1) {
      try { await disposeFiber(fibers[index]) }
      catch (error) {
        if (!failed) firstError = error
        failed = true
      }
    }
    if (failed) throw firstError
  }
  /** 预检整组后顺序挂载。失败以 initialMount 上报，消息带 preset ID；仅清理已获句柄，清理异常为 rollback:<id>。 */
  const mountOfficialAdapter = async (definitions) => {
    const expectedIds = [PRESET_ID, ...ROLE_IDS]
    if (definitions.length !== expectedIds.length || new Set(definitions.map((definition) => definition.id)).size !== expectedIds.length) {
      throw new Error('extra-plan: 预设定义数量或 ID 重复')
    }
    for (const [index, definition] of definitions.entries()) {
      if (definition.id !== expectedIds[index]) throw new Error('extra-plan: 预设 ID 必须为 ' + expectedIds[index])
      requireExecutorRow(definition.plugins, definition.id)
    }
    const officialAgentPreset = loadOfficialAgentPreset(installAnchor)
    const mounted = []
    for (const definition of definitions) {
      if (!active) break
      // register 抛错时宿主可能已经入表，不能按未尝试再挂，或按 ID 抢占不明归属。
      registrationStarted = true
      try {
        const fiber = await child.plugin(officialAgentPreset, definition)
        if (typeof fiber?.dispose !== 'function') throw new Error('未取得可释放的 adapter 句柄')
        mounted.push(fiber)
      } catch (error) {
        for (let index = mounted.length - 1; index >= 0; index -= 1) {
          try { await disposeFiber(mounted[index]) } catch (disposeError) {
            reportAdapterError(disposeError, 'rollback:' + definition.id)
          }
        }
        const detail = error instanceof Error ? error.message : String(error)
        throw new Error('mount ' + definition.id + ' failed: ' + detail)
      }
    }
    if (!active) {
      await disposeAdapterFibers(mounted)
      return
    }
    adapterFibers = mounted
  }
  const initialMount = async (rows, notifyInitial) => {
    if (!active) return
    const row = activeSettingsRow(rows ?? readRows())
    if (row === undefined) return
    const settingsValues = effectiveRowConfig(row)
    if (notifyInitial && onSettledSettings !== undefined) void settledSettingsUpdate([row])
    const result = await syncPreset({ settingsValues })
    if (!active) return
    const mainDefinition = result.plan?.definition ?? projectedAssetDefinition(settingsValues)
    await mountOfficialAdapter([mainDefinition, ...roleDefinitionsWithPresentation(mainDefinition)])
  }
  const requestMount = (rows, notifyInitial = false) => {
    if (!active || pendingMount !== undefined || registrationStarted) return
    pendingMount = Promise.resolve().then(() => initialMount(rows, notifyInitial)).catch((error) => {
      reportAdapterError(error, 'initialMount')
      console.warn('[dsh-extra-plan] initial mount/adapter failed（不阻断 settled/profile sync）：' + (error instanceof Error ? error.message : String(error)))
    }).finally(() => { pendingMount = undefined })
  }
  const offUpdate = typeof child.on === 'function' ? child.on('internal/update', () => {
    if (!active) return
    if (onSettledSettings === undefined) {
      requestMount()
      return
    }
    let rows
    try {
      rows = readRows()
    } catch (error) {
      void enqueueSettled(undefined, error)
      return
    }
    void settledSettingsUpdate(rows)
    requestMount(rows)
  }) : undefined
  const offOperation = typeof child.on === 'function'
    ? child.on('plugin-manager/operation', onBundleOperation, { global: true })
    : undefined
  const dispose = async () => {
    if (disposed) return undefined
    disposed = true
    active = false
    if (typeof offOperation === 'function') offOperation()
    if (typeof offUpdate === 'function') offUpdate()
    await pendingMount
    await settledQueue
    const mounted = adapterFibers
    adapterFibers = []
    await disposeAdapterFibers(mounted)
  }
  requestMount(undefined, true)
  return dispose
}


export { SETTINGS_ROW_ID }
