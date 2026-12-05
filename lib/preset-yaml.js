// YAML 解析、行定位与设置值捕获纯职责。
import { createRequire } from 'node:module'

function loadYaml() {
  const localRequire = createRequire(import.meta.url)
  return localRequire('js-yaml')
}

const yaml = loadYaml()
const JsExpr = new yaml.Type('tag:yaml.org,2002:js', {
  kind: 'scalar',
  resolve: (data) => typeof data === 'string',
  construct: (data) => ({ __jsExpr: data }),
  predicate: (data) => data !== null && typeof data === 'object' && typeof data.__jsExpr === 'string',
  represent: (data) => data.__jsExpr,
})
export const YAML_SCHEMA = yaml.JSON_SCHEMA.extend(JsExpr)
import {
  EXTRA_PLAN_SETTING_DEFINITIONS,
  SETTING_DEFINITIONS,
  SETTINGS_ROW_ID,
  getSettingDefinition,
  normalizeSettingValue,
  validateSettingValue,
} from './settings-contract.js'

// 多文档作者源（agent.cordis.yml：第一文档=主预设，第二文档=4 角色）只取第一文档；
// 空流仍返回 undefined，单文档结果与 yaml.load 逐字一致。
export function parsePresetYaml(text) {
  const documents = yaml.loadAll(text, { schema: YAML_SCHEMA })
  return documents.length === 0 ? undefined : documents[0]
}

function hasOwn(object, key) {
  return object !== null && typeof object === 'object' && Object.prototype.hasOwnProperty.call(object, key)
}

function pathParts(path) {
  return String(path).split('.').filter((part) => part !== '')
}

export function readPath(object, path) {
  let value = object
  for (const part of pathParts(path)) {
    if (!hasOwn(value, part)) return { exists: false, value: undefined }
    value = value[part]
  }
  return { exists: true, value }
}

/** 深度优先返回指定 id 的行；按对象身份去重。 */
export function rowsById(document, rowId) {
  const rows = []
  const seen = new Set()
  const visit = (value) => {
    if (value === null || typeof value !== 'object' || seen.has(value)) return
    seen.add(value)
    if (hasOwn(value, 'id') && value.id === rowId) rows.push(value)
    for (const child of Array.isArray(value) ? value : Object.values(value)) visit(child)
  }
  visit(document)
  return rows
}

function resolveLocator(document, locator) {
  // rowIds 分支（行身份模型）：逐行 id 各自收集候选后合计——0 条 missing、>1 条 ambiguous、
  // 恰 1 条时值 = modeByRowId[命中行 id]；该行 id 在 modeByRowId 无键即「值缺失」，返回 missing
  // 只有取到值时才判 ok；当前值来源由 settings 行统一归并。
  if (Array.isArray(locator.rowIds)) {
    const hits = []
    for (const rowId of locator.rowIds) {
      for (const row of rowsById(document, rowId)) hits.push({ rowId, row })
    }
    if (hits.length === 0) return { kind: 'missing', locator }
    if (hits.length > 1) return { kind: 'ambiguous', locator, matches: hits.length }
    const modeByRowId = locator.modeByRowId !== null && typeof locator.modeByRowId === 'object' ? locator.modeByRowId : {}
    if (!Object.prototype.hasOwnProperty.call(modeByRowId, hits[0].rowId)) return { kind: 'missing', locator }
    return { kind: 'ok', locator, row: hits[0].row, value: modeByRowId[hits[0].rowId] }
  }
  let rows = rowsById(document, locator.rowId)
  // 可选 rowName 精确过滤：settings 行落点从「id」收紧为「id + 规范 name」双条件，
  // 同 id 的旧行（如 name 为 @local/dsh-extra-plan/settings 的历史行）不再参与候选；
  // locator 无 rowName 时行为与收紧前逐字一致（源模板行、宿主行投影不受影响）。
  if (typeof locator.rowName === 'string') {
    rows = rows.filter((row) => row !== null && typeof row === 'object' && row.name === locator.rowName)
  }
  if (rows.length === 0) return { kind: 'missing', locator }
  if (rows.length > 1) return { kind: 'ambiguous', locator, matches: rows.length }
  const value = readPath(rows[0], locator.path)
  if (!value.exists) return { kind: 'missing', locator }
  return { kind: 'ok', locator, row: rows[0], value: value.value }
}

function locatorFor(definitionOrLocator) {
  if (definitionOrLocator !== null && definitionOrLocator !== undefined && definitionOrLocator.sourceLocator !== undefined) {
    return definitionOrLocator.sourceLocator
  }
  return definitionOrLocator
}

function aliasesFor(definitionOrLocator) {
  if (definitionOrLocator !== null && definitionOrLocator !== undefined && Array.isArray(definitionOrLocator.locatorAliases)) {
    return definitionOrLocator.locatorAliases
  }
  return []
}

/**
 * 行定位解析：接受 descriptor（用其 sourceLocator）或裸 locator { rowId, rowName?, path }。
 * 另支持「行身份型」形状 { rowIds: [...], modeByRowId: { rowId: 值 } }：该形状下值由命中的行 id 映射而来，
 * 没有叶键（path 不参与匹配）；多个行 id 合计恰 1 命中才算 ok，由调用方按 modeByRowId 反推 mode。
 * rowName 为字符串时先按 id 收集、再按 name 精确过滤（settings 行 = id + 规范 name）。
 * 多命中/别名歧义 → ambiguous；缺行或缺叶 → missing；否则 ok。
 */
export function resolveSetting(document, definitionOrLocator, options = {}) {
  const locators = [locatorFor(definitionOrLocator)]
  if (options.aliases !== false) locators.push(...aliasesFor(definitionOrLocator))
  const candidates = []
  let sawAmbiguous = false
  for (const locator of locators) {
    const result = resolveLocator(document, locator)
    if (result.kind === 'ambiguous') sawAmbiguous = true
    if (result.kind === 'ok') candidates.push(result)
  }
  if (candidates.length === 0) return sawAmbiguous ? { kind: 'ambiguous' } : { kind: 'missing' }
  if (candidates.length > 1 || sawAmbiguous) return { kind: 'ambiguous', matches: candidates.length }
  return candidates[0]
}

export function resolveTemplateSettingDefault(defaultText, key) {
  const definition = getSettingDefinition(key)
  if (definition === undefined) throw new Error('template default ' + String(key) + ': descriptor missing')
  let document
  try {
    document = parsePresetYaml(defaultText)
  } catch (error) {
    throw new Error('template default ' + key + ': YAML parse failed: ' + (error instanceof Error ? error.message : String(error)))
  }
  const result = resolveSetting(document, definition, { aliases: false })
  if (result.kind !== 'ok') throw new Error('template default ' + key + ': locator ' + result.kind)
  if (!validateSettingValue(definition, result.value)) {
    let expected = definition.scalarType
    if (expected === 'integer') {
      const { min, max } = definition.ui
      expected = Number.isInteger(min) && Number.isInteger(max)
        ? 'integer in [' + min + ', ' + max + ']'
        : 'positive integer'
    }
    throw new Error('template default ' + key + ': value invalid (expected ' + expected + ')')
  }
  return normalizeSettingValue(definition, result.value)
}

/**
 * 权威值捕获（settings 行）：逐项按 rowLocator（行 id SETTINGS_ROW_ID + 规范 name
 * SETTINGS_ROW_NAME + config.<key>）解析，逐项落四态（captured/missing/ambiguous/invalid），
 * 只有 captured 进 values。
 * 只有旧别名行（name 非规范值）时行候选为空 → 一律 missing，不再读旧行的值。
 * 行缺失/多命中/叶缺失一律 missing/ambiguous → 消费端回退。
 * rowPresent（按行 id 计数，不判 name）区分「settings 行缺席（不可判定，保守不改写现场）」
 * 与「行在但缺该项（可一次性回填）」；装载期严格校验据此区分出厂形态与行不完整。
 */
export function captureRowSettings(text, definitions) {
  const document = parsePresetYaml(text)
  const list = definitions === undefined ? EXTRA_PLAN_SETTING_DEFINITIONS : definitions
  const values = {}
  const states = {}
  for (const definition of list) {
    const result = resolveSetting(document, definition.rowLocator, { aliases: false })
    if (result.kind === 'missing') states[definition.key] = 'missing'
    else if (result.kind === 'ambiguous') states[definition.key] = 'ambiguous'
    else if (!validateSettingValue(definition, result.value)) states[definition.key] = 'invalid'
    else {
      values[definition.key] = normalizeSettingValue(definition, result.value)
      states[definition.key] = 'captured'
    }
  }
  return { document, values, states, rowPresent: rowsById(document, SETTINGS_ROW_ID).length > 0 }
}

/** 声明行 config.plugins 内按 id 定位子行（含 group 行的 config 子行数组，深度优先；找不到返回 null）。 */
export function findPluginsRow(plugins, rowId) {
  if (!Array.isArray(plugins)) return null
  for (const row of plugins) {
    if (row === null || typeof row !== 'object') continue
    if (row.id === rowId) return row
    if (Array.isArray(row.config)) {
      const nested = findPluginsRow(row.config, rowId)
      if (nested !== null) return nested
    }
  }
  return null
}


function inlineCommentIndex(value) {
  let quote = null
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i]
    if (quote === "'") {
      if (char === "'" && value[i + 1] === "'") { i += 1; continue }
      if (char === "'") quote = null
      continue
    }
    if (quote === '"') {
      if (char === '\\') { i += 1; continue }
      if (char === '"') quote = null
      continue
    }
    if (char === "'" || char === '"') { quote = char; continue }
    if (char === '#' && (i === 0 || /\s/.test(value[i - 1]))) return i
  }
  return -1
}

function lineIndent(line) {
  const match = line.match(/^ */)
  return match === null ? 0 : match[0].length
}

function withoutCr(line) {
  return line.endsWith('\r') ? line.slice(0, -1) : line
}

function parseRowId(line) {
  const body = withoutCr(line)
  const match = body.match(/^( *)(?:-\s*)id\s*:\s*(.*)$/)
  if (match === null) return null
  const valuePart = match[2]
  const comment = inlineCommentIndex(valuePart)
  const token = (comment === -1 ? valuePart : valuePart.slice(0, comment)).trim()
  if (token.startsWith("'") && token.endsWith("'") && token.length >= 2) return token.slice(1, -1).replace(/''/g, "'")
  if (token.startsWith('"') && token.endsWith('"') && token.length >= 2) {
    try { return JSON.parse(token) } catch { return token.slice(1, -1) }
  }
  return token
}

function parseMapKey(line) {
  const body = withoutCr(line)
  const match = body.match(/^ *(?!-)([A-Za-z0-9_.-]+)\s*:/)
  return match === null ? null : { key: match[1], indent: lineIndent(body) }
}

function rowEnd(lines, start, indent) {
  for (let i = start + 1; i < lines.length; i += 1) {
    const body = withoutCr(lines[i])
    const trimmed = body.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    if (lineIndent(body) <= indent) return i
  }
  return lines.length
}

function findDirectKey(lines, start, end, parentIndent, key) {
  let childIndent = null
  for (let i = start; i < end; i += 1) {
    const body = withoutCr(lines[i])
    const trimmed = body.trim()
    if (trimmed === '' || trimmed.startsWith('#')) continue
    const indent = lineIndent(body)
    if (indent <= parentIndent) return null
    const parsed = parseMapKey(body)
    if (childIndent === null) {
      if (parsed === null) return null
      childIndent = parsed.indent
    }
    if (indent < childIndent) return null
    if (indent !== childIndent || parsed === null) continue
    if (parsed.key === key) return i
  }
  return null
}

function textPathLine(lines, rowStart, rowEndIndex, rowIndent, path) {
  let start = rowStart + 1
  let parentIndent = rowIndent
  const parts = pathParts(path)
  for (let p = 0; p < parts.length; p += 1) {
    const index = findDirectKey(lines, start, rowEndIndex, parentIndent, parts[p])
    if (index === null) return null
    if (p === parts.length - 1) return index
    start = index + 1
    parentIndent = lineIndent(withoutCr(lines[index]))
  }
  return null
}

export function findTextLocatorMatches(text, definitionOrLocator) {
  const locator = locatorFor(definitionOrLocator)
  // rowIds（行身份模型）：逐行 id 各自匹配、合并返回，两个 executor 行 id 合计恰 1 才算 1 命中；
  // 行 id 本身即取值载体（无 config 叶键），命中项 line 取行 id 所在行。
  const rowIdList = Array.isArray(locator.rowIds) ? locator.rowIds : [locator.rowId]
  const lines = String(text).split('\n')
  const matches = []
  for (let i = 0; i < lines.length; i += 1) {
    if (!rowIdList.includes(parseRowId(lines[i]))) continue
    const indent = lineIndent(withoutCr(lines[i]))
    const end = rowEnd(lines, i, indent)
    // rowIds 定位器没有叶键：line 取「- id:」所在行下标，不是叶键行下标（勿按函数名误判）。
    const line = Array.isArray(locator.rowIds) ? i : textPathLine(lines, i, end, indent, locator.path)
    if (line !== null) matches.push({ rowStart: i, rowEnd: end, line })
  }
  return matches
}
