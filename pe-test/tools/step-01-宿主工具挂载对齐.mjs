// extra-plan 宿主工具挂载对齐（只读）：三分法 = ① 动态基准：宿主 dsh-web-app/presets/standard.patch.yml 展开后的全部包集合（缺任一标准包即 FAIL）；
// ② 本插件白名单：dsh-extra-plan（缺失即 FAIL）；③ 本插件开关组：toolPresentationMode 派生的 registry 包（仅作为允许项，不要求同时存在）；
// 出现 standard ∪ 白名单 ∪ 开关组之外的包即多挂（EXTRA FAIL）；四张角色 sheet 不做包策略检查，只核对 REDUNDANT。
// 三分法之外再加一重 disabled 写法对齐：主预设对每个 standard 包，必须使用与 standard 同包行相同的 disabled 状态集合
// （按包收集 canonical 后的 disabled 状态，undefined 视为启用 null，!!js 保留 __jsExpr 原文；不一致即 STANDARD-DISABLED FAIL；只对主预设执行）。
// 同时合并 dsh-base 与 dsh-web-app（含 cua）三层根级 patch 的最终 disabled+config，用于 REDUNDANT 比对。
// 只读：不写盘、不建目录、无更新模式；缺 DSH_INSTALL_ROOT 时打印结构化 SKIP 并以退出码 0 收场。
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCOPE = 'HOST-TOOL-ALIGN'
const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const PRESET_DIR = join(REPO_ROOT, 'assets', 'presets', 'extra-plan')
const ROLE_IDS = ['executor', 'planner', 'reviewer', 'prober']

// 三分法策略与同包 disabled 写法一致性检查只对主预设 extra-plan 生效；四张角色 sheet 不做包集合与 disabled 检查。
// ① 基准（动态）：宿主 standard.patch.yml 展开后的全部包集合；② 白名单：本插件自身包；③ 开关组：toolPresentationMode 派生的执行器包（只允许存在，不要求同时存在）。
const PRESET_WHITELIST_PACKAGES = ['dsh-extra-plan']
const SWITCH_GROUP_PACKAGES = ['dsh-tool-registry-native', 'dsh-tool-registry-ptc']
// registry 两个包是按 toolPresentationMode 派生的执行器行，与宿主同名同形行结构等价，不算冗余。
const REDUNDANT_EXEMPT_PACKAGES = new Set(SWITCH_GROUP_PACKAGES)

const RAW_INSTALL_ROOT = typeof process.env.DSH_INSTALL_ROOT === 'string' ? process.env.DSH_INSTALL_ROOT.trim() : ''
if (RAW_INSTALL_ROOT === '') {
  console.log('SKIP  ' + JSON.stringify({ scope: SCOPE, reason: '未设置 DSH_INSTALL_ROOT，跳过宿主工具行对齐核对' }))
  process.exit(0)
}
const INSTALL_ROOT = RAW_INSTALL_ROOT
const FULL = process.argv.includes('--full')

const { parsePresetYaml } = await import('../../lib/preset-yaml.js')

let pass = 0
let fail = 0
let skipped = 0
function ok(label) { pass += 1; console.log('PASS  ' + label) }
function bad(label) { fail += 1; console.log('FAIL  ' + label) }
function warn(label) { console.log('WARN  ' + label) }
function isRecord(value) { return value !== null && typeof value === 'object' && !Array.isArray(value) }

function packageDirOf(name) {
  const candidates = [
    join(INSTALL_ROOT, 'node_modules', '@deepseek-ai', name),
    join(INSTALL_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai', name),
  ]
  return candidates.find((dir) => existsSync(dir)) || null
}

console.log('INFO  HOST-TOOL-ALIGN DSH_INSTALL_ROOT=' + INSTALL_ROOT + ' full=' + FULL)

const BASE_DIR = packageDirOf('dsh-base')
const WEB_APP_DIR = packageDirOf('dsh-web-app')
const PATCH_LAYERS = [
  { layer: 'dsh-base', dir: BASE_DIR, file: 'cordis.patch.yml' },
  { layer: 'dsh-web-app', dir: WEB_APP_DIR, file: 'cordis.patch.yml' },
  { layer: 'dsh-web-app', dir: WEB_APP_DIR, file: 'cua.patch.yml' },
]

const rootRows = new Map()
const rowLayer = new Map()
const disabledLayer = new Map()
let merged = true

function applyPatch(layer, document) {
  for (const op of document) {
    if (!isRecord(op)) { warn('无法识别的 patch 操作（' + layer + '）：' + JSON.stringify(op)); continue }
    if (Array.isArray(op.insert)) {
      for (const row of op.insert) {
        if (!isRecord(row) || typeof row.id !== 'string' || row.id === '') {
          warn('insert 中的行缺少 id（' + layer + '），已忽略')
          continue
        }
        if (rootRows.has(row.id)) warn('insert 重复 id（' + layer + '）：' + row.id + '，后者生效')
        rootRows.set(row.id, structuredClone(row))
        rowLayer.set(row.id, layer)
        if (row.disabled !== undefined) disabledLayer.set(row.id, layer)
      }
      continue
    }
    if (typeof op.id === 'string' && op.id !== '') {
      const target = rootRows.get(op.id)
      if (target === undefined) {
        warn('patch 目标 id 不存在，按合并语义忽略（' + layer + '）：' + op.id)
        continue
      }
      for (const [key, value] of Object.entries(op)) {
        if (key === 'id') continue
        target[key] = structuredClone(value)
        if (key === 'disabled') disabledLayer.set(op.id, layer)
      }
      continue
    }
    warn('无法识别的 patch 操作（' + layer + '）：' + JSON.stringify(op))
  }
}

for (const spec of PATCH_LAYERS) {
  const label = spec.layer + '/' + spec.file
  if (spec.dir === null) {
    bad('宿主包目录缺失：' + spec.layer + '（已尝试 DSH_INSTALL_ROOT 下 node_modules/@deepseek-ai/<包> 与 node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/<包>）')
    merged = false
    continue
  }
  const patchFile = join(spec.dir, spec.file)
  if (!existsSync(patchFile)) { bad('宿主 patch 文件缺失：' + label + ' path=' + patchFile); merged = false; continue }
  let document
  try { document = parsePresetYaml(readFileSync(patchFile, 'utf8')) } catch (error) { bad('宿主 patch 解析失败：' + label + ' — ' + error.message); merged = false; continue }
  if (!Array.isArray(document)) { bad('宿主 patch 未解析为操作数组：' + label); merged = false; continue }
  applyPatch(spec.layer, document)
}

if (merged && rootRows.size > 0) {
  ok('三层根级 patch 合并完成：dsh-base/cordis.patch.yml → dsh-web-app/cordis.patch.yml → dsh-web-app/cua.patch.yml，根层行 ' + rootRows.size)
  const disabledTrue = [...rootRows.values()].filter((row) => row.disabled === true).sort((a, b) => String(a.id).localeCompare(String(b.id)))
  const webAppDisabled = disabledTrue.filter((row) => disabledLayer.get(row.id) === 'dsh-web-app')
  console.log('HOST-SWITCH-SNAPSHOT 合并根层最终 disabled:true 行 ' + disabledTrue.length + ' 条（dsh-web-app 层 ' + webAppDisabled.length + ' 条，其余为 dsh-base 层）')
  for (const row of disabledTrue) console.log('  - ' + row.id + ' [' + (disabledLayer.get(row.id) || rowLayer.get(row.id) || 'unknown') + ']')
  console.log('HOST-SWITCH-SNAPSHOT dsh-web-app 层 disabled:true id：' + webAppDisabled.map((row) => row.id).join(', '))
}

// ── 三分法基准：宿主 standard 预设的包集合（standard.patch.yml，展开 group 子行）。──
const STANDARD_FILE = WEB_APP_DIR === null ? null : join(WEB_APP_DIR, 'presets', 'standard.patch.yml')
const standardPackages = new Set()
const standardDisabledByPackage = new Map()
let standardAvailable = false
if (STANDARD_FILE === null) {
  bad('STANDARD-PRESENT 基准不可读：dsh-web-app 包目录缺失')
} else if (!existsSync(STANDARD_FILE)) {
  bad('STANDARD-PRESENT 基准不可读：standard.patch.yml 缺失 path=' + STANDARD_FILE)
} else {
  try {
    const standardDoc = parsePresetYaml(readFileSync(STANDARD_FILE, 'utf8'))
    const standardPlugins = collectStandardPlugins(standardDoc)
    if (standardPlugins.length === 0) throw new Error('未找到 config.plugins 数组')
    for (const row of standardPlugins) {
      if (!isRecord(row)) continue
      if (row.group === true || row.name === 'cordis:group') continue
      if (row.name === '@deepseek-ai/dsh-agent-preset') continue
      const pkg = normalizedPackageName(row.name)
      if (pkg !== null) {
        standardPackages.add(pkg)
        const states = standardDisabledByPackage.get(pkg) || new Set()
        states.add(canonical(row.disabled === undefined ? null : row.disabled))
        standardDisabledByPackage.set(pkg, states)
      }
    }
    if (standardPackages.size === 0) throw new Error('标准包集合为空')
    standardAvailable = true
    ok('STANDARD-PRESENT 基准载入：' + STANDARD_FILE + '（标准包 ' + standardPackages.size + ' 个）')
  } catch (error) {
    bad('STANDARD-PRESENT 基准解析失败：standard.patch.yml — ' + (error instanceof Error ? error.message : String(error)))
  }
}

function flattenPlugins(plugins) {
  const rows = []
  const visit = (items) => {
    if (!Array.isArray(items)) return
    for (const row of items) {
      if (!isRecord(row)) continue
      rows.push(row)
      if (Array.isArray(row.config)) visit(row.config)
    }
  }
  visit(plugins)
  return rows
}

// standard.patch.yml 是 patch 操作数组；包装行 @deepseek-ai/dsh-agent-preset 的 config.plugins 才是标准行。
function collectStandardPlugins(document) {
  const found = []
  const visit = (node) => {
    if (Array.isArray(node)) {
      for (const item of node) visit(item)
      return
    }
    if (!isRecord(node)) return
    if (Array.isArray(node.config?.plugins)) {
      found.push(...flattenPlugins(node.config.plugins))
      return
    }
    for (const child of Object.values(node)) visit(child)
  }
  visit(document)
  return found
}

function normalizedPackageName(name) {
  if (typeof name !== 'string' || name === '') return null
  if (name.startsWith('cordis:')) return null
  return name.startsWith('@deepseek-ai/') ? name.slice('@deepseek-ai/'.length) : name
}

// 归一化：解析后已无注释，这里再固定键序、压缩空白（对象/数组换行），!!js 保留原文串（__jsExpr）。
function canonical(value) {
  if (value === undefined) return 'undefined'
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map((item) => canonical(item)).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}'
}

function setupSignature(row) {
  return canonical({
    disabled: row.disabled === undefined ? null : row.disabled,
    config: row.config === undefined ? null : row.config,
  })
}

const hostRowsByName = new Map()
for (const row of rootRows.values()) {
  const pkg = normalizedPackageName(row.name)
  if (pkg === null) continue
  const list = hostRowsByName.get(pkg) || []
  list.push(row)
  hostRowsByName.set(pkg, list)
}

function redundantRowsOf(presetRows) {
  const found = []
  for (const row of presetRows) {
    const pkg = normalizedPackageName(row.name)
    if (pkg === null || REDUNDANT_EXEMPT_PACKAGES.has(pkg)) continue
    const hostList = hostRowsByName.get(pkg)
    if (hostList === undefined) continue
    if (row.disabled === true) continue
    const signature = setupSignature(row)
    const match = hostList.find((hostRow) => hostRow.disabled !== true && setupSignature(hostRow) === signature)
    if (match !== undefined) found.push({ row, hostRow: match, pkg })
  }
  return found
}

const MAIN_FILE = join(PRESET_DIR, 'preset-definition.generated.yml')
const DEFINITION_SPECS = [{ file: MAIN_FILE, label: 'preset-definition.generated.yml', policies: true }]
for (const roleId of ROLE_IDS) {
  DEFINITION_SPECS.push({
    file: join(PRESET_DIR, 'preset-definition-extra-plan-' + roleId + '.generated.yml'),
    label: 'preset-definition-extra-plan-' + roleId + '.generated.yml',
    policies: false,
  })
}

for (const spec of DEFINITION_SPECS) {
  if (!existsSync(spec.file)) { bad('预设 definition 缺失：' + spec.label); continue }
  let definition
  try { definition = parsePresetYaml(readFileSync(spec.file, 'utf8')) } catch (error) { bad('预设 definition 解析失败：' + spec.label + ' — ' + error.message); continue }
  if (!isRecord(definition) || !Array.isArray(definition.plugins)) { bad('预设 definition 缺少 plugins 数组：' + spec.label); continue }
  const presetId = typeof definition.id === 'string' && definition.id !== '' ? definition.id : spec.label
  const rows = flattenPlugins(definition.plugins)
  ok('预设 definition 解析成功：' + spec.label + '（id=' + presetId + '，plugins 含 group 展开共 ' + rows.length + ' 行）')
  const presetPackages = rows.map((row) => normalizedPackageName(row.name)).filter((name) => name !== null)
  console.log('SHEET ' + presetId)
  if (!spec.policies) {
    console.log('  STANDARD-PRESENT / WHITELIST / EXTRA / STANDARD-DISABLED 空：三分法策略与 disabled 写法检查只对主预设 extra-plan 生效')
  } else if (!standardAvailable) {
    bad('[' + presetId + '] STANDARD-PRESENT 无法核对：standard 基准不可读')
  } else {
    console.log('  STANDARD-PRESENT')
    const missingStandard = [...standardPackages].filter((pkg) => !presetPackages.includes(pkg))
    if (missingStandard.length === 0) ok('[' + presetId + '] STANDARD-PRESENT 全部标准包已挂载（' + standardPackages.size + ' 个，缺包 0）')
    for (const pkg of missingStandard) bad('[' + presetId + '] STANDARD-PRESENT 缺包 ' + pkg + '：预设 plugins 未挂载 @deepseek-ai/' + pkg)
    console.log('  WHITELIST')
    const missingWhitelist = PRESET_WHITELIST_PACKAGES.filter((pkg) => !presetPackages.includes(pkg))
    if (missingWhitelist.length === 0) ok('[' + presetId + '] WHITELIST 全部已挂载（缺包 0）：' + PRESET_WHITELIST_PACKAGES.join(', '))
    for (const pkg of missingWhitelist) bad('[' + presetId + '] WHITELIST 缺包 ' + pkg + '：预设 plugins 未挂载 ' + pkg)
    console.log('  EXTRA')
    const allowed = new Set([...standardPackages, ...PRESET_WHITELIST_PACKAGES, ...SWITCH_GROUP_PACKAGES])
    const extras = [...new Set(presetPackages)].filter((pkg) => !allowed.has(pkg))
    if (extras.length === 0) ok('[' + presetId + '] EXTRA 0 条（无 standard ∪ 白名单 ∪ 开关组之外的包）')
    for (const pkg of extras) bad('[' + presetId + '] EXTRA 多挂 ' + pkg + '：不在 standard ∪ 白名单 ∪ 开关组内')
    console.log('  STANDARD-DISABLED')
    const presetDisabledByPackage = new Map()
    for (const row of rows) {
      const pkg = normalizedPackageName(row.name)
      if (pkg === null) continue
      const states = presetDisabledByPackage.get(pkg) || new Set()
      states.add(canonical(row.disabled === undefined ? null : row.disabled))
      presetDisabledByPackage.set(pkg, states)
    }
    const disabledFailBefore = fail
    let disabledChecked = 0
    for (const pkg of standardPackages) {
      if (!presetPackages.includes(pkg)) continue // 缺包仍由 STANDARD-PRESENT 报红，本段不重复报
      disabledChecked += 1
      const expected = [...(standardDisabledByPackage.get(pkg) || [])].sort()
      const actual = [...(presetDisabledByPackage.get(pkg) || [])].sort()
      if (expected.length === actual.length && expected.every((state, index) => state === actual[index])) continue
      bad('[' + presetId + '] STANDARD-DISABLED 不一致 ' + pkg + '：standard 集合=' + JSON.stringify(expected) + '，预设集合=' + JSON.stringify(actual))
    }
    if (fail === disabledFailBefore) ok('[' + presetId + '] STANDARD-DISABLED 全部一致（' + disabledChecked + ' 个已挂载 standard 包的 disabled 状态集合与 standard 相同）')
  }
  console.log('  REDUNDANT')
  if (!merged || rootRows.size === 0) {
    skipped += 1
    console.log('    （未执行：根层 patch 合并不完整，无法与宿主最终态比对）')
    continue
  }
  const redundant = redundantRowsOf(rows)
  if (redundant.length === 0) {
    ok('[' + presetId + '] REDUNDANT 0 条（registry 包 dsh-tool-registry-native / dsh-tool-registry-ptc 结构性豁免）')
  } else {
    for (const item of redundant) {
      bad('[' + presetId + '] REDUNDANT 与宿主同名行等价：' + item.pkg + '（预设行 id=' + String(item.row.id) + '，宿主行 id=' + String(item.hostRow.id) + '）')
    }
  }
}

console.log('通过 ' + pass + ', 失败 ' + fail + ', 跳过 ' + skipped)
if (fail > 0) process.exitCode = 1
