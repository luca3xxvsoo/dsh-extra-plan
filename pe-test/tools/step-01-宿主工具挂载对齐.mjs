// 只读核对主预设：宿主 standard 的包与启用规则、本插件固定必挂包、所选设置模式的执行器行。
import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolveAbsoluteReadTarget } from '../../lib/path-policy.js'
import { DEFAULT_SETTINGS, EXECUTOR_TOOL_NAME_PREFIX, HOST_ROW_IDS } from '../../lib/settings-contract.js'
import { createOutput } from '../_shared/test-output.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { host: true })

const SCOPE = 'HOST-TOOL-ALIGN'
const WEB_PACKAGE = '@deepseek-ai/dsh-web-app'
const PRESET_PACKAGE = '@deepseek-ai/dsh-agent-preset'
const MAIN_FILE = fileURLToPath(new URL('../../assets/presets/extra-plan/preset-definition.generated.yml', import.meta.url))
// 完整分类与变更规则见维护手册「主预设工具挂载硬性合同」。名单增删须由用户确认。
const REQUIRED_PACKAGES = [
  // 插件自身需要。
  'dsh-extra-plan',
  '@deepseek-ai/dsh-tool-cordis',
  // 主会话应有，四角色不挂整包。
  '@deepseek-ai/dsh-tool-subagent-control',
  '@deepseek-ai/dsh-tool-subagent',
  '@deepseek-ai/dsh-tool-ask-user',
  '@deepseek-ai/dsh-tool-todo',
  '@deepseek-ai/dsh-progress-updates',
  // 主会话应有，四角色按角色配置裁剪包内部分工具。
  '@deepseek-ai/dsh-tool-fs',
  '@deepseek-ai/dsh-tool-web',
]
const EXECUTOR_ROWS_BY_MODE = new Map(Object.entries(HOST_ROW_IDS.toolPresentationMode)
  .map(([mode, id]) => [mode, { id, name: EXECUTOR_TOOL_NAME_PREFIX + mode }]))
const EXECUTOR_ROW_IDS = new Set([...EXECUTOR_ROWS_BY_MODE.values()].map((row) => row.id))
const EXECUTOR_PACKAGES = new Set([...EXECUTOR_ROWS_BY_MODE.values()].map((row) => row.name))

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function realPathWithin(root, candidate) {
  const real = realpathSync(candidate)
  const rel = relative(root, real)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) throw new Error('路径超出显式宿主根：' + candidate)
  return real
}

function packageDirOf(root) {
  const candidates = [
    join(root, 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', WEB_PACKAGE),
    join(root, 'node_modules', WEB_PACKAGE),
  ]
  for (const dir of candidates) {
    try {
      const manifest = realPathWithin(root, join(dir, 'package.json'))
      if (JSON.parse(readFileSync(manifest, 'utf8')).name === WEB_PACKAGE) return dir
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') throw error
    }
  }
  throw new Error('显式宿主根内找不到 ' + WEB_PACKAGE + ' 的包清单')
}

// 只沿宿主识别的结构组展开插件行；普通插件的 config 不参与树遍历。
function* rowsIn(rows) {
  if (!Array.isArray(rows)) throw new Error('插件行不是数组')
  for (const row of rows) {
    if (!isRecord(row) || typeof row.name !== 'string' || row.name === '') throw new Error('插件行缺少有效 name')
    yield row
    if (row.group === true) yield* rowsIn(row.config)
  }
}

function standardPluginsOf(document) {
  if (!Array.isArray(document)) throw new Error('standard 补丁不是操作数组')
  const entries = []
  for (const op of document) {
    if (!isRecord(op)) throw new Error('standard 补丁操作不是映射')
    const { id, insert, name, ...overrides } = op
    const hasId = typeof id === 'string' && id !== ''
    // 后插入的同 id 条目接收 override；组替换后旧子项不再参与定位。
    const target = hasId ? [...rowsIn(entries)].findLast((row) => row.id === id) : undefined
    if (insert !== undefined) {
      if (!Array.isArray(insert)) throw new Error('standard 补丁 insert 不是数组')
      if (!hasId) entries.push(...insert)
      else if (target?.group === true) target.config.push(...insert)
    } else if (target !== undefined && (!name || name === target.name)) {
      for (const [key, value] of Object.entries(overrides)) {
        if (key === '__proto__') throw new Error('standard 补丁含非法字段')
        target[key] = value
      }
    }
  }
  const wrappers = [...rowsIn(entries)].filter((row) => row.name === PRESET_PACKAGE && row.config?.id === 'standard')
  if (wrappers.length !== 1 || !Array.isArray(wrappers[0].config.plugins)) throw new Error('未找到唯一的 standard 插件列表')
  return wrappers[0].config.plugins
}

function disabledRule(disabled, inherited) {
  if (disabled === undefined || disabled === false) return inherited
  if (disabled === true) return true
  if (!isRecord(disabled) || typeof disabled.__jsExpr !== 'string') throw new Error('disabled 须为布尔值或 !!js')
  return inherited === true ? true : [...inherited, disabled.__jsExpr]
}

function inventoryOf(plugins) {
  const states = new Map()
  function collect(rows, inherited) {
    if (!Array.isArray(rows)) throw new Error('插件行不是数组')
    for (const row of rows) {
      if (!isRecord(row) || typeof row.name !== 'string' || row.name === '') throw new Error('插件行缺少有效 name')
      const rule = disabledRule(row.disabled, inherited)
      if (row.group === true) collect(row.config, rule)
      else if (!row.name.startsWith('cordis:')) {
        const packageRules = states.get(row.name) ?? new Set()
        packageRules.add(JSON.stringify(rule))
        states.set(row.name, packageRules)
      }
    }
  }
  collect(plugins, [])
  return states
}

export async function runHostToolAlignment({
  installRoot = process.env.DSH_INSTALL_ROOT,
  definitionFile = MAIN_FILE,
  expectedMode = DEFAULT_SETTINGS.toolPresentationMode,
  output = createOutput(),
} = {}) {
  const rawRoot = typeof installRoot === 'string' ? installRoot.trim() : ''
  if (rawRoot === '') {
    output.marker('SKIP', { scope: SCOPE, reason: '未设置 DSH_INSTALL_ROOT' })
    output.summary(0, 0, { skip: 1 })
    return 0
  }
  let standard
  let standardFile
  let loadYaml
  try {
    const root = realpathSync(resolveAbsoluteReadTarget(rawRoot, 'DSH_INSTALL_ROOT').path)
    standardFile = realPathWithin(root, join(packageDirOf(root), 'presets', 'standard.patch.yml'))
    const { YAML_SCHEMA } = await import('../../lib/preset-yaml.js')
    const yaml = createRequire(import.meta.url)('js-yaml')
    loadYaml = (file) => yaml.load(readFileSync(file, 'utf8'), { schema: YAML_SCHEMA })
    standard = inventoryOf(standardPluginsOf(loadYaml(standardFile)))
    if (standard.size === 0) throw new Error('标准包集合为空')
  } catch (error) {
    output.marker('INCOMPLETE', { scope: SCOPE, reason: error.message })
    output.summary(0, 0, { incomplete: 1 })
    return 1
  }
  let pass = 0
  let fail = 0
  const check = (ok, label, expected, actual) => {
    if (ok) pass += 1
    else fail += 1
    output.assertion(ok, label, expected, actual)
  }
  let main
  let executorRows
  try {
    const definition = loadYaml(definitionFile)
    if (!isRecord(definition) || definition.id !== 'extra-plan') throw new Error('主预设 id 必须是 extra-plan')
    main = inventoryOf(definition.plugins)
    // 必须按实际叶行数计数，不能用已去重的包集合充当执行器身份。
    executorRows = [...rowsIn(definition.plugins)]
      .filter((row) => row.group !== true && (EXECUTOR_ROW_IDS.has(row.id) || EXECUTOR_PACKAGES.has(row.name)))
      .map(({ id, name }) => ({ id, name }))
  } catch (error) {
    check(false, '主预设不可核对', '有效的 extra-plan 主预设', error.message)
    output.summary(pass, fail)
    return 1
  }
  output.emit('INFO  ' + SCOPE + ' standard=' + standardFile)
  const allowed = new Set([...standard.keys(), ...REQUIRED_PACKAGES, ...EXECUTOR_PACKAGES])
  const missingStandard = [...standard.keys()].filter((pkg) => !main.has(pkg))
  const missingRequired = REQUIRED_PACKAGES.filter((pkg) => !main.has(pkg))
  const extra = [...main.keys()].filter((pkg) => !allowed.has(pkg))
  check(missingStandard.length === 0, 'STANDARD-PRESENT 标准包无缺失', [], missingStandard)
  check(missingRequired.length === 0, 'REQUIRED 本插件固定必挂包无缺失', [], missingRequired)
  check(extra.length === 0, 'EXTRA 没有额外挂载', [], extra)
  const expectedExecutor = EXECUTOR_ROWS_BY_MODE.get(expectedMode)
  check(expectedExecutor !== undefined && executorRows.length === 1 && executorRows[0].id === expectedExecutor.id && executorRows[0].name === expectedExecutor.name,
    'SWITCH-SELECTED 所选执行器恰一行，期望模式 ' + String(expectedMode),
    expectedExecutor === undefined ? { mode: [...EXECUTOR_ROWS_BY_MODE.keys()] } : [expectedExecutor],
    expectedExecutor === undefined ? { mode: expectedMode, rows: executorRows } : executorRows)
  for (const [pkg, states] of standard) {
    if (!main.has(pkg)) continue
    const expected = [...states].sort()
    const actual = [...main.get(pkg)].sort()
    check(expected.length === actual.length && expected.every((state, i) => state === actual[i]), 'STANDARD-DISABLED ' + pkg, expected.map(JSON.parse), actual.map(JSON.parse))
  }
  output.summary(pass, fail)
  return fail === 0 ? 0 : 1
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.exitCode = await runHostToolAlignment()
}
