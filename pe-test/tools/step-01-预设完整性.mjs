// extra-plan 预设静态校验：只读工作区模板，不访问生产 DSH_HOME。
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { makeFixtureDir } from '../_shared/workspace-paths.mjs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import { Script } from 'node:vm'
import { buildAsyncHookSource } from '../_shared/host-deps.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { host: true })
const {
  SETTING_DEFINITIONS,
  parsePresetYaml,
  resolveSetting,
  findTextLocatorMatches,
  resolveTemplateSettingDefault,
} = await import('../../lib/preset-settings.js')
import { DEFAULT_SETTINGS, DEFAULT_EXPLORE_BUDGET, DEFAULT_PLANNER_PROMPT_SUFFIX } from '../../lib/preset-defaults.generated.js'
const { generateRuntimeDefaults, renderRuntimeDefaults, renderPresetDefinition, renderRoleDefinitions, secondDocumentOf, ROLE_IDS, roleDefinitionFile, ROLE_LAST_ROW_BY_MODE } = await import('../../scripts/generate-runtime-defaults.mjs')
import { HOST_CORDIS_TOOLS } from '../../lib/assembly-presentation.js'
import { HOST_ROW_IDS, EXECUTOR_TOOL_NAME_PREFIX, MODE_BY_ROW_ID } from '../../lib/settings-contract.js'
const { parsePresetDefinition, pluginRows } = await import('../../lib/preset-sync.js')
const { YAML_SCHEMA } = await import('../../lib/preset-yaml.js')

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))
const DSH_INSTALL_ROOT = typeof process.env.DSH_INSTALL_ROOT === 'string' && process.env.DSH_INSTALL_ROOT.trim() !== ''
  ? process.env.DSH_INSTALL_ROOT.trim()
  : null
// 两个精确目标，最新在前；这里独立锁定预期，不从被测清单反推。
const TARGET_PEER_RANGE = '0.4.0-rc.2 || 0.4.0-rc.1'
const LEGACY_HOST_VERSIONS = ['0.1.7-rc.1', '0.1.7-rc.2', '0.2.0-rc.1', '0.2.0-rc.2']
const TARGET_SCHEMASTERY_PEER = '~3.21.0'
const PRESET_DIR = join(REPO_ROOT, 'assets', 'presets', 'extra-plan')
const file = join(PRESET_DIR, 'agent.cordis.yml')
const presetFile = join(PRESET_DIR, 'preset.yml')
const generatedFile = join(REPO_ROOT, 'lib', 'preset-defaults.generated.js')
const definitionGeneratedFile = join(PRESET_DIR, 'preset-definition.generated.yml')
const coreManifestFile = join(REPO_ROOT, 'package.json')
const assemblySource = readFileSync(join(REPO_ROOT, 'lib', 'assembly-presentation.js'), 'utf8')

function targetManifestPath(name) {
  if (DSH_INSTALL_ROOT === null) return null
  const candidates = [
    join(DSH_INSTALL_ROOT, 'node_modules', '@deepseek-ai', name, 'package.json'),
    join(DSH_INSTALL_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai', name, 'package.json'),
  ]
  return candidates.find((path) => existsSync(path)) || null
}
function targetManifest(name) {
  const path = targetManifestPath(name)
  if (path === null) return null
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return null }
}
const targetDshManifestPath = targetManifestPath('dsh')
const targetDshLlmManifestPath = targetManifestPath('dsh-llm')
const targetDsh = targetManifest('dsh')
const targetDshLlm = targetManifest('dsh-llm')
const targetDshVersion = targetDsh !== null && typeof targetDsh.version === 'string' ? targetDsh.version : '缺失'
const targetDshLlmVersion = targetDshLlm !== null && typeof targetDshLlm.version === 'string' ? targetDshLlm.version : '缺失'
console.log('INFO  HOST 真实安装根=' + (DSH_INSTALL_ROOT === null ? '未设置' : DSH_INSTALL_ROOT) + ' dsh=' + targetDshVersion + ' path=' + String(targetDshManifestPath) + ' dsh-llm=' + targetDshLlmVersion + ' path=' + String(targetDshLlmManifestPath))
const COMPACT = process.argv.includes('--compact')
let rows
let preset
try {
  rows = parsePresetYaml(readFileSync(file, 'utf8'))
  preset = parsePresetYaml(readFileSync(presetFile, 'utf8'))
} catch (error) {
  console.error('FAIL  工作区模板 YAML 解析失败: ' + error.message)
  process.exit(1)
}
let pass = 0
let fail = 0
let skipped = 0
let notRun = 0
if (Array.isArray(rows)) {
  pass += 1
  if (!COMPACT) console.log('PASS  工作区 agent/preset YAML 解析成功（' + rows.length + ' 行）')
} else {
  fail += 1
  console.log('FAIL  工作区 agent 模板 YAML 未解析为行数组（实际类型：' + (rows === null ? 'null' : typeof rows) + '）')
}
if (!Array.isArray(preset) && preset !== null && typeof preset === 'object') {
  pass += 1
  if (!COMPACT) console.log('PASS  preset.yml 解析为有效映射结构')
} else {
  fail += 1
  console.log('FAIL  preset.yml 不是有效映射结构（实际类型：' + (Array.isArray(preset) ? '数组' : (preset === null ? 'null' : typeof preset)) + '）')
}

// 从 dsh-tool-cordis 读取 Cordis 呈现面的宿主真值，并与 lib/assembly-presentation.js 的
// HOST_CORDIS_TOOLS 比对；未知 deny 名会使 tools.restrict() 抛错。
const cordisTools = HOST_CORDIS_TOOLS

function check(label, condition) {
  if (condition) { pass += 1; if (!COMPACT) console.log('PASS  ' + label) }
  else { fail += 1; console.log('FAIL  ' + label) }
}

// S-静态安装包入口：显式读取 DSH_INSTALL_ROOT 下 dsh-tool-cordis 已安装包入口，提取工具名静态集合；
// 未设置目标根时不伪造声明版本的宿主结论。
const hostCordisManifestPath = targetManifestPath('dsh-tool-cordis')
const hostCordisEntry = hostCordisManifestPath === null ? null : join(dirname(hostCordisManifestPath), 'lib', 'index.js')
if (hostCordisEntry !== null && existsSync(hostCordisEntry)) {
  const registeredCordis = [...readFileSync(hostCordisEntry, 'utf8').matchAll(/name:\s*["'](cordis_[a-z_]+)["']/g)].map((m) => m[1])
  const truth = [...HOST_CORDIS_TOOLS].sort().join(',')
  const actual = [...new Set(registeredCordis)].sort().join(',')
  check('S-静态安装包入口工具名集合 = HOST_CORDIS_TOOLS（' + actual + '）', actual === truth)
} else {
  skipped += 1
  console.log('SKIP  {"scope":"HOST-CORDIS","reason":"本机未安装 dsh-tool-cordis 已安装包，未进行静态安装包入口工具名核对"}')
}

function flatten(list) {
  const out = []
  for (const row of list) {
    if (row === null || typeof row !== 'object') continue
    out.push(row)
    if (row.group === true && Array.isArray(row.config)) out.push(...flatten(row.config))
  }
  return out
}

const definitionGeneratedText = readFileSync(definitionGeneratedFile, 'utf8')
let definitionDoc = null
let definitionParseError = null
try { definitionDoc = parsePresetYaml(definitionGeneratedText) } catch (error) { definitionParseError = error instanceof Error ? error.message : String(error); definitionDoc = null }
const definitionPlugins = Array.isArray(definitionDoc?.plugins) ? definitionDoc.plugins : []
const runtimeRows = definitionPlugins
const all = flatten(runtimeRows)
const subagentRows = all.filter((row) => row.name === '@deepseek-ai/dsh-tool-subagent' && row.disabled !== true)
// 宿主契约：persona 与 toolFilter 会被宿主抛错，四行 config 只允许 provider/toolName/agentPreset 三键；
// 人设与工具面改由角色预设承载（agentPreset 指向 4 个角色 id）。
const ROLE_PRESET_OF_TOOL = { subagent: 'extra-plan-executor', subagent_plan: 'extra-plan-planner', subagent_review: 'extra-plan-reviewer', subagent_probe: 'extra-plan-prober' }
check('T2 四行 tool-subagent 齐备且按 toolName 对应角色预设', subagentRows.length === 4 && Object.keys(ROLE_PRESET_OF_TOOL).every((toolName) => subagentRows.some((row) => row.config && row.config.toolName === toolName)))
for (const row of subagentRows) {
  const config = row.config !== null && typeof row.config === 'object' ? row.config : {}
  const keys = Object.keys(config).sort().join(',')
  check('T2 tool-subagent[' + config.toolName + '] 恰三键 provider/toolName/agentPreset 且 agentPreset 指向角色 id',
    keys === 'agentPreset,provider,toolName' && config.provider === 'spawn' && ROLE_PRESET_OF_TOOL[config.toolName] === config.agentPreset)
}
const names = all.map((row) => typeof row.name === 'string' ? row.name : '')
const required = [
  '@deepseek-ai/dsh-persona', 'dsh-extra-plan', '@deepseek-ai/dsh-tool-ask-user',
  '@deepseek-ai/dsh-tool-subagent', '@deepseek-ai/dsh-tool-subagent-control',
  '@deepseek-ai/dsh-compaction-basic', '@deepseek-ai/dsh-tool-cordis',
]
for (const req of required) {
  if (names.includes(req)) { pass += 1 } else { fail += 1; console.log('FAIL  缺少行: ' + req) }
}

const agentText = readFileSync(file, 'utf8')
// 设置白名单 locator 的唯一性只在【第一文档（主预设）】内统计：源模板是多文档（第一文档=主预设，
// 第二文档=4 角色），第二文档的角色 tools 行不是权威声明——回填工具面后 tool-web 在四个角色段
// 各出现一次（角色 fetch: false、主行 fetch: true 不同形），全文统计会把 1 次污染成 5 次。断言语义不变：权威文档内每个
// sourceLocator 仍必须恰好命中 1 次，命中 0 次或 ≥2 次照样 FAIL。
const mainPresetText = (() => {
  const lines = agentText.split('\n')
  const separator = lines.findIndex((line) => /^---\s*$/.test(line))
  return (separator === -1 ? lines : lines.slice(0, separator)).join('\n')
})()
const locatorChecks = SETTING_DEFINITIONS.map((definition) => {
  const parsed = resolveSetting(rows, definition, { aliases: false })
  const textMatches = findTextLocatorMatches(mainPresetText, definition.sourceLocator)
  return { definition, parsed, textMatches }
})
const locatorProblems = []
if (SETTING_DEFINITIONS.length !== 13) locatorProblems.push('白名单总数=' + SETTING_DEFINITIONS.length + '（期望13）')
for (const item of locatorChecks) {
  if (item.parsed.kind !== 'ok') locatorProblems.push(item.definition.key + ' 解析 kind=' + String(item.parsed.kind) + '（期望ok）')
  const hitCount = item.textMatches.length
  if (hitCount !== 1) locatorProblems.push(item.definition.key + ' sourceLocator ' + (hitCount === 0 ? '缺失（命中0次，期望恰1次）' : hitCount > 1 ? '有歧义（命中' + hitCount + '次，期望恰1次）' : '命中次数异常（' + hitCount + '次，期望恰1次）'))
}
if (SETTING_DEFINITIONS.length === 13 && locatorProblems.length === 0) {
  pass += 1
  if (!COMPACT) console.log('PASS  设置白名单恰有13个唯一sourceLocator（第一文档权威声明内各命中 1 次）')
} else {
  fail += 1
  console.log('FAIL  设置白名单 locator 不完整或有歧义' + (locatorProblems.length > 0 ? '，原因: ' + locatorProblems.join('; ') : ''))
}
const defaults = Object.fromEntries(locatorChecks.map((item) => [item.definition.key, item.parsed.kind === 'ok' ? item.parsed.value : undefined]))
const crossDefinition = SETTING_DEFINITIONS.find((item) => item.key === 'crossProviderPlannerModel')
if (crossDefinition !== undefined && crossDefinition.sourceLocator.rowId === 'extra-plan' && crossDefinition.sourceLocator.path === 'config.crossProviderPlannerModel' && crossDefinition.scalarType === 'boolean' && crossDefinition.validator(true) && !crossDefinition.validator('true') && crossDefinition.ui.control === 'select' && crossDefinition.ui.options.join('/') === 'true/false' && crossDefinition.locatorAliases.length === 0) {
  pass += 1
  if (!COMPACT) console.log('PASS  crossProviderPlannerModel descriptor 严格为 boolean select 且无 alias')
} else {
  fail += 1
  console.log('FAIL  crossProviderPlannerModel descriptor 不符合契约')
}
const creativeDefinition = SETTING_DEFINITIONS.find((item) => item.key === 'creativeMode')
if (creativeDefinition !== undefined && creativeDefinition.sourceLocator.rowId === 'extra-plan' && creativeDefinition.sourceLocator.path === 'config.creativeMode' && creativeDefinition.scalarType === 'boolean' && creativeDefinition.validator(true) && !creativeDefinition.validator('true') && !creativeDefinition.validator(1) && creativeDefinition.validator(false) && creativeDefinition.ui.control === 'select' && creativeDefinition.ui.options.join('/') === 'true/false' && creativeDefinition.ui.locale === 'creativeMode' && creativeDefinition.ui.section === 'general' && creativeDefinition.locatorAliases.length === 0) {
  pass += 1
  if (!COMPACT) console.log('PASS  creativeMode descriptor 严格为 boolean select 且无 alias')
} else {
  fail += 1
  console.log('FAIL  creativeMode descriptor 不符合契约')
}
const otherDefinition = SETTING_DEFINITIONS.find((item) => item.key === 'otherAgentModel')
if (otherDefinition !== undefined && otherDefinition.sourceLocator.rowId === 'extra-plan' && otherDefinition.sourceLocator.path === 'config.otherAgentModel' && otherDefinition.scalarType === 'string' && otherDefinition.validator('') && otherDefinition.validator('  model  ') && !otherDefinition.validator(123) && otherDefinition.ui.control === 'model-select' && otherDefinition.ui.locale === 'otherAgentModel' && otherDefinition.ui.section === 'pro' && otherDefinition.locatorAliases.length === 0) {
  pass += 1
  if (!COMPACT) console.log('PASS  otherAgentModel descriptor 严格为 string model-select 且无 alias')
} else {
  fail += 1
  console.log('FAIL  otherAgentModel descriptor 不符合契约')
}
const plannerDefinition = SETTING_DEFINITIONS.find((item) => item.key === 'plannerModel')
check('plannerModel descriptor 动态下拉且仍为原字符串合同', plannerDefinition?.ui.control === 'model-select' && plannerDefinition.scalarType === 'string' && plannerDefinition.validator('') && !plannerDefinition.validator(123) && plannerDefinition.normalize(' explicit-id ') === 'explicit-id')
if (defaults.plannerModel === '' && defaults.crossProviderPlannerModel === false && defaults.creativeMode === false && defaults.exploreBudget === 18 && defaults.modelProbeTimeoutSeconds === 3 && defaults.otherAgentModel === '' && defaults.plannerReasoningEffort === '' && defaults.otherAgentReasoningEffort === '' && defaults.anchoredBootstrap === true && defaults.runcodeCatchGate === false && defaults.toolPresentationMode === 'native' && defaults.reviewerUsesPlannerModel === false && defaults.plannerPromptSuffix === '你的深度思考部分需要以"好了，现在我以全局视角来看待这个问题"开头') {
  pass += 1
  if (!COMPACT) console.log('PASS  新版模板 13 项默认值来自实际叶值（creativeMode=false，跨提供商=false，otherAgentModel=空串，两推理等级=空串，验收者pro=false）')
} else {
  fail += 1
  console.log('FAIL  新版模板默认值不符合验收锚点')
}

// ── T1 纯 definition 资产（官方 adapter 由 preset-sync 内部挂载） ──────────────
const definitionText = definitionGeneratedText
check('T1 生成资产是纯 definition（无 insert wrapper/官方独立公开行）',
  !definitionText.includes('insert:') && !definitionText.includes('preset-extra-plan') && !definitionText.includes("name: '@deepseek-ai/dsh-agent-preset'"))
const definitionIsObject = definitionDoc !== null && typeof definitionDoc === 'object' && !Array.isArray(definitionDoc)
check('T1 definition 元数据与 preset.yml 一致、plugins 顶层为数组' + (definitionParseError === null ? '' : '，YAML解析异常: ' + definitionParseError),
  definitionIsObject && definitionDoc.id === 'extra-plan' && definitionDoc.name === preset?.name && definitionDoc.description === preset?.description && definitionDoc.order === 100 && Array.isArray(definitionDoc?.plugins))
check('T1 作者源 plugins 为数组、主包 specifier', Array.isArray(rows) && (agentText.match(/name: 'dsh-extra-plan'/g) || []).length === 1)
check('T1 definition 与作者源 parsed plugins 深等、主包 specifier 且无旧运行时 specifier', Array.isArray(definitionDoc?.plugins) && JSON.stringify(definitionPlugins) === JSON.stringify(rows) && all.filter((row) => row?.name === 'dsh-extra-plan').length === 1 && !definitionText.includes('@local/dsh-extra-plan'))
const groupIds = definitionPlugins.filter((row) => row?.group === true).map((row) => row?.id)
const delegationGroup = definitionPlugins.find((row) => row?.id === 'delegation')
const compactionGroup = definitionPlugins.find((row) => row?.id === 'compaction')
const planningGroup = definitionPlugins.find((row) => row?.id === 'planning')
const extraPlanGroup = definitionPlugins.find((row) => row?.id === 'extra-plan-group')
check('T1 四组 group/子行数量保持 1/1/3/5', groupIds.join('|') === 'extra-plan-group|planning|compaction|delegation' && Array.isArray(extraPlanGroup?.config) && extraPlanGroup.config.length === 1 && Array.isArray(planningGroup?.config) && planningGroup.config.length === 1 && Array.isArray(compactionGroup?.config) && compactionGroup.config.length === 3 && Array.isArray(delegationGroup?.config) && delegationGroup.config.length === 5)
const delegationIsolate = delegationGroup?.isolate !== null && typeof delegationGroup?.isolate === 'object' && !Array.isArray(delegationGroup?.isolate) ? delegationGroup.isolate : {}
const compactionIsolate = compactionGroup?.isolate !== null && typeof compactionGroup?.isolate === 'object' && !Array.isArray(compactionGroup?.isolate) ? compactionGroup.isolate : {}
const planningIsolate = planningGroup?.isolate !== null && typeof planningGroup?.isolate === 'object' && !Array.isArray(planningGroup?.isolate) ? planningGroup.isolate : {}
const extraPlanIsolate = extraPlanGroup?.isolate !== null && typeof extraPlanGroup?.isolate === 'object' && !Array.isArray(extraPlanGroup?.isolate) ? extraPlanGroup.isolate : {}
const groupIsolatesAreObjects = [delegationGroup, compactionGroup, planningGroup, extraPlanGroup].every((group) => group?.isolate !== null && typeof group?.isolate === 'object' && !Array.isArray(group?.isolate))
check('T1 四组 isolate 全部为 true、保留模型选择隔离与 planMode 隔离', groupIsolatesAreObjects && delegationIsolate.subagentModelSelection === true && planningIsolate.planMode === true && compactionIsolate.compaction === true && compactionIsolate.toolResultPruner === true && Object.values(delegationIsolate).concat(Object.values(compactionIsolate), Object.values(planningIsolate), Object.values(extraPlanIsolate)).every((value) => value === true))
check('T1 压缩三行与 Standard 对齐：Basic 使用宿主默认值、保留手动压缩与裁剪限制',
  isDeepStrictEqual(compactionGroup?.config, [
    { id: 'compaction-basic', name: '@deepseek-ai/dsh-compaction-basic' },
    { id: 'command-compact', name: '@deepseek-ai/dsh-command-compact' },
    { id: 'tool-result-pruner', name: '@deepseek-ai/dsh-compaction-tool-result-pruner', config: { thresholdChars: 8192, headChars: 4096, tailChars: 1024 } },
  ]))
check('T1 definition 保留 raw !!js marker 文本与官方技能表达式', definitionText.includes('!!js') && definitionText.includes("createRequire(baseUrl).resolve('@deepseek-ai/dsh-agent-preset/package.json')") && definitionText.includes("'skills')"))
check('T1 官方适配器与技能文件未复制进本仓', !existsSync(join(PRESET_DIR, 'skills')) && !existsSync(join(PRESET_DIR, 'agent.cordis.official.yml')))
// skill-filesystem 作者真源仍需保留 watch:false/bundledSkillDir。
const skillFsBlockText = agentText.slice(agentText.indexOf('- id: skill-filesystem'), agentText.indexOf('- id: tool-skill'))
const skillFsConfigText = skillFsBlockText.slice(skillFsBlockText.indexOf('\n  config:') + 1)
const skillFsRow = Array.isArray(rows) ? rows.find((row) => row.id === 'skill-filesystem') : undefined
check('T1 skill-filesystem 行保留 watch:false 与 bundledSkillDir、不含 customSkillDirs', skillFsRow !== undefined && skillFsRow.config !== undefined && skillFsRow.config.watch === false && skillFsConfigText.includes('bundledSkillDir:') && !skillFsConfigText.includes('customSkillDirs:'))
check('T1 作者源保留官方 preset registry 说明', agentText.includes('dsh-agent-preset-registry 会拒绝挂载'))
// YAML exploreBudget 是作者真源，生成模块只保存派生 fallback；非法 source 不覆盖 sentinel。
const packageJson = JSON.parse(readFileSync(coreManifestFile, 'utf8'))
const generatedText = readFileSync(generatedFile, 'utf8')
const EXPECTED_DEFAULT_SETTINGS = { anchoredBootstrap: true, creativeMode: false, toolPresentationMode: 'native', runcodeCatchGate: false, crossProviderPlannerModel: false, plannerModel: '', plannerPromptSuffix: '你的深度思考部分需要以"好了，现在我以全局视角来看待这个问题"开头', exploreBudget: 18, modelProbeTimeoutSeconds: 3, otherAgentModel: '', plannerReasoningEffort: '', otherAgentReasoningEffort: '', reviewerUsesPlannerModel: false }
check('B2 导入生成物 DEFAULT_SETTINGS 恰十三键/值/冻结且旧别名同值', Object.isFrozen(DEFAULT_SETTINGS) && isDeepStrictEqual(DEFAULT_SETTINGS, EXPECTED_DEFAULT_SETTINGS) && DEFAULT_EXPLORE_BUDGET === DEFAULT_SETTINGS.exploreBudget && DEFAULT_PLANNER_PROMPT_SUFFIX === DEFAULT_SETTINGS.plannerPromptSuffix && resolveTemplateSettingDefault(agentText, 'exploreBudget') === DEFAULT_SETTINGS.exploreBudget && resolveTemplateSettingDefault(agentText, 'plannerPromptSuffix') === DEFAULT_SETTINGS.plannerPromptSuffix)

check('B2 render 文本与已提交生成模块逐字一致', renderRuntimeDefaults(agentText) === generatedText)
check('B2 definition render 与提交资产逐字一致且 package 仅装载 cordis.patch.yml', renderPresetDefinition(agentText, readFileSync(presetFile, 'utf8')) === definitionGeneratedText && JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).dsh.bundle.patch === './cordis.patch.yml')
const packageFiles = Array.isArray(packageJson.files) ? packageJson.files : []
const detailFile = 'README_SIM.md'
check('B2 中英文插件详情显式指向已纳入 npm 清单的精简稿', packageFiles.includes(detailFile)
  && existsSync(join(REPO_ROOT, detailFile))
  && ['zh', 'en'].every((lang) => JSON.parse(readFileSync(join(REPO_ROOT, 'locale', lang + '.json'), 'utf8')).meta?.detail === detailFile))
const rootLicenseFile = join(REPO_ROOT, 'LICENSE')
const rootLicenseText = existsSync(rootLicenseFile) ? readFileSync(rootLicenseFile, 'utf8') : null
check('M4 核心包 LICENSE 存在于包根且为 MIT 文本', rootLicenseText !== null && rootLicenseText.trim().length > 0 && rootLicenseText.includes('MIT License'))
check('M4 核心包 package.json license=MIT', packageJson.license === 'MIT')
check('B2 package 保留生成器文件与手动生成命令', packageFiles.includes('scripts/generate-runtime-defaults.mjs') && packageJson.scripts['generate:runtime-defaults'] === 'node scripts/generate-runtime-defaults.mjs')
check('M1 核心 manifest name/version/repository/client/deps/patch/private 契约', packageJson.name === 'dsh-extra-plan' && packageJson.repository === 'git+https://github.com/luca3xxvsoo/dsh-extra-plan.git' && packageJson.dsh?.bundle?.patch === './cordis.patch.yml' && packageJson.dsh?.client?.platform === 'web' && Array.isArray(packageJson.dsh?.client?.inject) && packageJson.dependencies?.['js-yaml'] === '^4.2.0' && !Object.prototype.hasOwnProperty.call(packageJson, 'private') && !JSON.stringify(packageJson).includes('@local/dsh-extra-plan'))
check('M2 插件包版本为 1.9.3', packageJson.version === '1.9.3')
check('M2 核心包 engines.dsh 与三项 @deepseek-ai peer 同为双精确声明（新版本在前）',
  packageJson.engines?.dsh === TARGET_PEER_RANGE
  && packageJson.peerDependencies?.['@deepseek-ai/dsh'] === TARGET_PEER_RANGE
  && packageJson.peerDependencies?.['@deepseek-ai/dsh-llm'] === TARGET_PEER_RANGE
  && packageJson.peerDependencies?.['@deepseek-ai/dsh-agent-preset'] === TARGET_PEER_RANGE)
check('M2 核心 exports/files 保持所需子路径与 peer 声明', packageJson.exports?.['.'] === './index.js' && packageJson.exports?.['./settings'] === './lib/settings.js' && packageFiles.includes('index.js') && packageFiles.includes('lib/') && packageFiles.includes('locale/') && packageFiles.includes('cordis.patch.yml') && packageJson.peerDependencies?.['@deepseek-ai/dsh'] === TARGET_PEER_RANGE && packageJson.peerDependencies?.['@deepseek-ai/dsh-llm'] === TARGET_PEER_RANGE && packageJson.peerDependencies?.['@deepseek-ai/dsh-agent-preset'] === TARGET_PEER_RANGE && packageJson.peerDependencies?.['@deepseek-ai/schemastery'] === TARGET_SCHEMASTERY_PEER)
// ── T3 角色预设链：作者源第二文档 4 角色 + 4 个生成 definition（persona 逐字相等） ─────
const roleSourceText = secondDocumentOf(agentText)
const roleSource = parsePresetYaml(roleSourceText)
const roleRow = Array.isArray(roleSource) ? roleSource : []
const EXPECTED_ROLE_NAMES = {
  'extra-plan-executor': '按需规划模式-执行者',
  'extra-plan-planner': '按需规划模式-规划者',
  'extra-plan-reviewer': '按需规划模式-验收者',
  'extra-plan-prober': '按需规划模式-探查者',
}
check('T3 角色作者源 4 项且 id/order 唯一（101..104）',
  roleRow.length === 4 && JSON.stringify(roleRow.map((role) => role.id)) === JSON.stringify([...ROLE_IDS])
  && JSON.stringify(roleRow.map((role) => role.order)) === JSON.stringify([101, 102, 103, 104]))
const mainExtraRow = definitionPlugins.find((row) => row?.id === 'extra-plan-group' && Array.isArray(row.config))?.config.find((row) => row?.id === 'extra-plan')
const mainExtraConfigJson = mainExtraRow === undefined ? 'missing' : JSON.stringify(mainExtraRow.config)
const CONTROL_TOOL_SOURCE = '@deepseek-ai/dsh-tool-subagent-control'
const LIST_AGENTS_TOOL_SOURCE = '@deepseek-ai/dsh-tool-subagent-control/list-agents'
const mainAuthorRows = flatten(Array.isArray(rows) ? rows : [])
const mainDefinitionRows = flatten(definitionDoc !== null && typeof definitionDoc === 'object' && Array.isArray(definitionDoc.plugins) ? definitionDoc.plugins : [])
check('T3 主作者源控制行恰 1 行', mainAuthorRows.filter((row) => row.name === CONTROL_TOOL_SOURCE).length === 1)
check('T3 主作者源无 list-agents 控制子行', mainAuthorRows.filter((row) => row.name === LIST_AGENTS_TOOL_SOURCE).length === 0)
check('T3 主 definition 控制行恰 1 行', mainDefinitionRows.filter((row) => row.name === CONTROL_TOOL_SOURCE).length === 1)
check('T3 主 definition 无 list-agents 控制子行', mainDefinitionRows.filter((row) => row.name === LIST_AGENTS_TOOL_SOURCE).length === 0)
check('T3 主 definition 网页工具保持 fetch:true', mainDefinitionRows.some((row) => row.name === '@deepseek-ai/dsh-tool-web' && row.config?.fetch === true))
for (const role of roleRow) {
  const roleFile = roleDefinitionFile(role.id, PRESET_DIR)
  let roleDef = null
  try { roleDef = parsePresetYaml(readFileSync(roleFile, 'utf8')) } catch (error) { roleDef = null }
  check('T3 ' + role.id + ' definition 可解析', roleDef !== null)
  const leading = roleDef === null ? [] : roleDef.plugins.slice(0, 2).map((row) => row.id)
  check('T3 ' + role.id + ' definition 首两行为 persona/extra-plan、config 与主预设逐字相等、persona 与作者源逐字相等',
    roleDef !== null && roleDef.id === role.id && roleDef.order === role.order && roleDef.name === EXPECTED_ROLE_NAMES[role.id] && roleDef.name === role.name && roleDef.description === role.description
    && JSON.stringify(leading) === JSON.stringify(['persona', 'extra-plan'])
    && roleDef.plugins[0].name === '@deepseek-ai/dsh-persona' && roleDef.plugins[0].config?.prefix === role.personaPrefix
    && roleDef.plugins[1].name === 'dsh-extra-plan' && JSON.stringify(roleDef.plugins[1].config) === mainExtraConfigJson)
  const toolRows = roleDef === null ? [] : roleDef.plugins.slice(2)
  const toolNames = toolRows.map((row) => row.name)
  // 四角色一律不挂：控制/委派/工作流/交互类工具；list-agents 子行在 0.2.2 已并入控制包根入口，此处仍保留该 specifier 作为「不得出现」的防护。
  const forbidden = ['@deepseek-ai/dsh-tool-subagent-control', '@deepseek-ai/dsh-tool-subagent', '@deepseek-ai/dsh-tool-subagent-control/list-agents', '@deepseek-ai/dsh-tool-workflow', '@deepseek-ai/dsh-workflow-ptc', '@deepseek-ai/dsh-tool-ralph', '@deepseek-ai/dsh-tool-ask-user', '@deepseek-ai/dsh-tool-todo']
  const fsRow = toolRows.find((row) => row.name === '@deepseek-ai/dsh-tool-fs')
  const webRow = toolRows.find((row) => row.name === '@deepseek-ai/dsh-tool-web')
  const writable = fsRow !== undefined && fsRow.config !== undefined && fsRow.config.write === true
  const readOnlyOk = role.id === 'extra-plan-executor'
    ? fsRow !== undefined && (fsRow.config === undefined || (fsRow.config.write !== false && fsRow.config.edit !== false))
    : fsRow !== undefined && fsRow.config?.write === false && fsRow.config?.edit === false
  const shellRows = toolNames.filter((name) => name === '@deepseek-ai/dsh-tool-pwsh' || name === '@deepseek-ai/dsh-tool-bash')
  // 工具面回填 5f3cc68 实际可见面：四角色均挂双 shell（pwsh/bash，按平台条件 disabled）、
  // tool-web（fetch:false）与只读 tool-cordis。
  check('T3 ' + role.id + ' 工具面按只读/可写/shell 规则裁剪',
    forbidden.every((name) => !toolNames.includes(name))
    && readOnlyOk
    && shellRows.length === 2
    && toolNames.includes('@deepseek-ai/dsh-tool-fs-search') && toolNames.includes('@deepseek-ai/dsh-tool-skill')
    && toolNames.includes('@deepseek-ai/dsh-skill-filesystem') && toolNames.includes('@deepseek-ai/dsh-tool-jobs')
    && webRow?.config?.fetch === false && toolNames.includes('@deepseek-ai/dsh-tool-cordis')
    && (!writable || role.id === 'extra-plan-executor'))
}
let renderedRoles = []
let roleRenderError = null
try { renderedRoles = renderRoleDefinitions(roleSourceText, definitionGeneratedText) } catch (error) { roleRenderError = error instanceof Error ? error.message : String(error) }
check('T3 角色 definition 渲染与已提交 4 个生成物逐字一致（生成器单源）' + (roleRenderError === null ? '' : '，异常: ' + roleRenderError),
  roleRenderError === null && renderedRoles.length === ROLE_IDS.length && renderedRoles.every((role) => readFileSync(roleDefinitionFile(role.roleId, PRESET_DIR), 'utf8') === role.text))

const generatedBeforeCheck = readFileSync(generatedFile)
const definitionBeforeCheck = readFileSync(definitionGeneratedFile)
let checkPassed = false
try {
  generateRuntimeDefaults({ workspaceRoot: REPO_ROOT.replace(/[\\/]+$/, ''), sourcePath: file, outputPath: generatedFile, check: true })
  checkPassed = true
} catch (error) {
  const detail = error instanceof Error ? { message: error.message, stack: error.stack ?? '', root: REPO_ROOT } : { message: String(error), stack: '', root: REPO_ROOT }
  console.error('B2 --check error ' + JSON.stringify(detail))
  checkPassed = false
}
check('B2 --check 通过且不写生成物', checkPassed && readFileSync(generatedFile).equals(generatedBeforeCheck) && readFileSync(definitionGeneratedFile).equals(definitionBeforeCheck))

const generatorFixtureContext = makeFixtureDir({ label: 'runtime-defaults' })
const generatorFixture = generatorFixtureContext.root
const generatorDefaults = (options = {}) => generateRuntimeDefaults({ workspaceRoot: generatorFixtureContext.workspaceRoot, ...options })
try {
  const validMini = [
    '- id: extra-plan',
    '  config:',
    '    anchoredBootstrap: true',
    '    creativeMode: false',
    '    runcodeCatchGate: false',
    '    crossProviderPlannerModel: false',
    '    plannerModel: deepseek-v4-pro',
    "    otherAgentModel: ''",
    "    plannerReasoningEffort: ''",
    "    otherAgentReasoningEffort: ''",
    '    exploreBudget: 18',
    '    modelProbeTimeoutSeconds: 3',
    '    plannerPromptSuffix: plain-suffix',
    '    reviewerUsesPlannerModel: false',
    '- id: tool-web',
    '  config:',
    '    fetch: true',
    '- id: tool-executor-native',
    "  name: '@deepseek-ai/dsh-tool-executor-native'",
    '',
  ].join('\n')
  const validSource = join(generatorFixture, 'valid.yml')
  const validOutput = join(generatorFixture, 'valid.generated.js')
  writeFileSync(validSource, validMini, 'utf8')
  const validRendered = renderRuntimeDefaults(validMini)
  generatorDefaults({ sourcePath: validSource, outputPath: validOutput })
  check('B2 完整十三项（含由行身份派生的 toolPresentationMode） source/output 可生成并逐字等于 render', readFileSync(validOutput, 'utf8') === validRendered)
  const richSuffix = '前缀 "引号"\\路径\n换行'
  const richMini = validMini.replace('    plannerPromptSuffix: plain-suffix\n', '    plannerPromptSuffix: ' + JSON.stringify(richSuffix) + '\n')
  const richSource = join(generatorFixture, 'rich.yml')
  const richOutput = join(generatorFixture, 'rich.generated.js')
  writeFileSync(richSource, richMini, 'utf8')
  generatorDefaults({ sourcePath: richSource, outputPath: richOutput })
  const richModule = await import(pathToFileURL(richOutput).href + '?rich=' + String(Date.now()))
  check('B2 合法 false/空串/引号反斜线换行后缀以导入值对拍', richModule.DEFAULT_SETTINGS.anchoredBootstrap === true && richModule.DEFAULT_SETTINGS.creativeMode === false && richModule.DEFAULT_SETTINGS.otherAgentModel === '' && richModule.DEFAULT_SETTINGS.plannerReasoningEffort === '' && richModule.DEFAULT_SETTINGS.otherAgentReasoningEffort === '' && richModule.DEFAULT_SETTINGS.plannerPromptSuffix === richSuffix)
  const mismatchOutput = join(generatorFixture, 'mismatch.generated.js')
  writeFileSync(mismatchOutput, 'SENTINEL-CHECK', 'utf8')
  let mismatchFailed = false
  try { generatorDefaults({ sourcePath: validSource, outputPath: mismatchOutput, check: true }) } catch { mismatchFailed = true }
  check('B2 --check 不一致时非 0 且不改 sentinel', mismatchFailed && readFileSync(mismatchOutput, 'utf8') === 'SENTINEL-CHECK')
  let missingFailed = false
  try { generatorDefaults({ sourcePath: validSource, outputPath: join(generatorFixture, 'missing.generated.js'), check: true }) } catch { missingFailed = true }
  check('B2 --check 缺失生成物时非 0', missingFailed)
  const replaceLine = (text, from, to) => text.replace(from + '\n', to + '\n')
  const invalidTemplates = [
    ['missing-anchoredBootstrap', validMini.replace('    anchoredBootstrap: true\n', '')],
    ['missing-creativeMode', validMini.replace('    creativeMode: false\n', '')],
    ['missing-runcodeCatchGate', validMini.replace('    runcodeCatchGate: false\n', '')],
    ['missing-crossProviderPlannerModel', validMini.replace('    crossProviderPlannerModel: false\n', '')],
    ['missing-plannerModel', validMini.replace('    plannerModel: deepseek-v4-pro\n', '')],
    ['missing-otherAgentModel', validMini.replace("    otherAgentModel: ''\n", '')],
    ['missing-plannerReasoningEffort', validMini.replace("    plannerReasoningEffort: ''\n", '')],
    ['missing-otherAgentReasoningEffort', validMini.replace("    otherAgentReasoningEffort: ''\n", '')],
    ['missing-exploreBudget', validMini.replace('    exploreBudget: 18\n', '')],
    ['missing-plannerPromptSuffix', validMini.replace('    plannerPromptSuffix: plain-suffix\n', '')],
    ['missing-toolPresentationMode', validMini.replace('- id: tool-executor-native\n', '')],
    ['wrong-anchoredBootstrap', replaceLine(validMini, '    anchoredBootstrap: true', "    anchoredBootstrap: 'true'")],
    ['wrong-creativeMode', replaceLine(validMini, '    creativeMode: false', '    creativeMode: 0')],
    ['wrong-runcodeCatchGate', replaceLine(validMini, '    runcodeCatchGate: false', '    runcodeCatchGate: no')],
    ['wrong-crossProviderPlannerModel', replaceLine(validMini, '    crossProviderPlannerModel: false', '    crossProviderPlannerModel: 0')],
    ['wrong-plannerModel', replaceLine(validMini, '    plannerModel: deepseek-v4-pro', '    plannerModel: 18')],
    ['wrong-otherAgentModel', replaceLine(validMini, "    otherAgentModel: ''", '    otherAgentModel: 18')],
    ['wrong-plannerReasoningEffort', replaceLine(validMini, "    plannerReasoningEffort: ''", '    plannerReasoningEffort: 18')],
    ['wrong-otherAgentReasoningEffort', replaceLine(validMini, "    otherAgentReasoningEffort: ''", '    otherAgentReasoningEffort: 18')],
    ['wrong-exploreBudget', replaceLine(validMini, '    exploreBudget: 18', "    exploreBudget: '18'")],
    ['wrong-plannerPromptSuffix', replaceLine(validMini, '    plannerPromptSuffix: plain-suffix', '    plannerPromptSuffix: 18')],
    ['wrong-toolPresentationMode', replaceLine(validMini, '- id: tool-executor-native', '- id: tool-executor-unknown')],
    ['duplicate-locator', validMini.replace('    plannerModel: deepseek-v4-pro\n', '    plannerModel: deepseek-v4-pro\n    plannerModel: another-model\n')],
    ['budget-zero', replaceLine(validMini, '    exploreBudget: 18', '    exploreBudget: 0')],
    ['budget-negative', replaceLine(validMini, '    exploreBudget: 18', '    exploreBudget: -1')],
    ['budget-decimal', replaceLine(validMini, '    exploreBudget: 18', '    exploreBudget: 1.5')],
    ['timeout-missing', validMini.replace('    modelProbeTimeoutSeconds: 3\n', '')],
    ...[0, 31, 1.5, "'3'"].map(value => ['timeout-' + value, replaceLine(validMini, '    modelProbeTimeoutSeconds: 3', '    modelProbeTimeoutSeconds: ' + value)]),
    ['yaml-syntax', replaceLine(validMini, '    plannerModel: deepseek-v4-pro', '    plannerModel: [broken')],
    ['duplicate-executor', validMini.replace('- id: tool-executor-native\n', '- id: tool-executor-native\n- id: tool-executor-ptc\n')],
  ]
  const invalidTemplateMessages = {
    'wrong-anchoredBootstrap': 'template default anchoredBootstrap: value invalid (expected boolean)',
    'wrong-plannerPromptSuffix': 'template default plannerPromptSuffix: value invalid (expected string)',
    'budget-zero': 'template default exploreBudget: value invalid (expected positive integer)',
    'timeout-31': 'template default modelProbeTimeoutSeconds: value invalid (expected integer in [1, 30])',
    'missing-toolPresentationMode': 'template default toolPresentationMode: locator missing',
    'wrong-toolPresentationMode': 'template default toolPresentationMode: locator missing',
    'duplicate-executor': 'template default toolPresentationMode: locator ambiguous',
  }
  for (const [label, sourceText] of invalidTemplates) {
    const sourcePath = join(generatorFixture, label + '.yml')
    const outputPath = join(generatorFixture, label + '.generated.js')
    const sentinel = 'SENTINEL-' + label
    writeFileSync(sourcePath, sourceText, 'utf8')
    writeFileSync(outputPath, sentinel, 'utf8')
    let failed = false
    let diagnostic
    try { generatorDefaults({ sourcePath, outputPath }) } catch (error) {
      failed = true
      diagnostic = error.message
    }
    check('B2 非法模板 ' + label + ' 失败且不覆盖 sentinel', failed && readFileSync(outputPath, 'utf8') === sentinel)
    if (Object.hasOwn(invalidTemplateMessages, label)) {
      check('B2 模板错误诊断 ' + label, diagnostic === invalidTemplateMessages[label])
    }
  }
  check('B2 超时整数上界 30 合法', resolveTemplateSettingDefault(replaceLine(validMini, '    modelProbeTimeoutSeconds: 3', '    modelProbeTimeoutSeconds: 30'), 'modelProbeTimeoutSeconds') === 30)
  for (const mode of ['native', 'ptc']) {
    const modeTemplate = validMini.replaceAll('tool-executor-native', 'tool-executor-' + mode)
    check('B2 作者模板由单一行身份推断 ' + mode, resolveTemplateSettingDefault(modeTemplate, 'toolPresentationMode') === mode)
  }
} finally {
  rmSync(generatorFixture, { recursive: true, force: true })
}

function snapshot(paths, includeMtime = true) {
  return paths.map((path) => {
    const bytes = readFileSync(path)
    return { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), ...(includeMtime ? { mtimeMs: statSync(path).mtimeMs } : {}) }
  })
}

// G3 客户端七产物夹具：显式临时 source/output 才启用 client，仓库 client 只读对拍。
const g3ClientFixture = makeFixtureDir({ label: 'runtime-client-g3' }).root
try {
  const outputDir = join(g3ClientFixture, 'outputs')
  const sourcePath = join(g3ClientFixture, 'client-source.js')
  const clientOutputPath = join(outputDir, 'client.js')
  const outputPath = join(outputDir, 'preset-defaults.generated.js')
  const definitionOutputPath = join(outputDir, 'preset-definition.generated.yml')
  const roleDefinitionDir = join(outputDir, 'roles')
  const rolePaths = ROLE_IDS.map((roleId) => roleDefinitionFile(roleId, roleDefinitionDir))
  const sevenPaths = [outputPath, definitionOutputPath, ...rolePaths, clientOutputPath]
  const clientSource = readFileSync(join(REPO_ROOT, 'lib/client.js'), 'utf8')
  writeFileSync(sourcePath, clientSource, 'utf8')
  const sevenOptions = { sourcePath: file, outputPath, metaSourcePath: presetFile, definitionOutputPath, roleDefinitionDir, clientSourcePath: sourcePath, clientOutputPath }
  const outsideClientBlock = (text) => {
    const begin = text.indexOf('// BEGIN GENERATED SETTINGS FIELDS')
    const end = text.indexOf('// END GENERATED SETTINGS FIELDS')
    if (begin < 0 || end < begin) return null
    const endLine = end + '// END GENERATED SETTINGS FIELDS'.length
    return text.slice(0, begin) + '\u0000' + text.slice(endLine)
  }
  generatorDefaults(sevenOptions)
  check('G3 七产物临时 client 明确启用并逐路径存在', sevenPaths.length === 7 && sevenPaths.every((path) => existsSync(path)) && readFileSync(clientOutputPath, 'utf8').includes('// BEGIN GENERATED SETTINGS FIELDS'))
  const generatedClientText = readFileSync(clientOutputPath, 'utf8')
  const clientBlockStart = generatedClientText.indexOf('// BEGIN GENERATED SETTINGS FIELDS')
  const clientBlockEnd = generatedClientText.indexOf('// END GENERATED SETTINGS FIELDS')
  const clientBlock = clientBlockStart >= 0 && clientBlockEnd > clientBlockStart ? generatedClientText.slice(clientBlockStart, clientBlockEnd) : ''
  check('G3 client 只替换标记区块且区块外字节不变/metadata 无默认值与函数', outsideClientBlock(generatedClientText) === outsideClientBlock(clientSource) && ['anchoredBootstrap','creativeMode','toolPresentationMode','runcodeCatchGate','crossProviderPlannerModel','plannerModel','plannerPromptSuffix','exploreBudget','modelProbeTimeoutSeconds','otherAgentModel','plannerReasoningEffort','otherAgentReasoningEffort','reviewerUsesPlannerModel'].every((key) => clientBlock.includes('\"key\":\"' + key + '\"')) && !clientBlock.includes('defaultValue') && !clientBlock.includes('validator') && !clientBlock.includes('function '))
  check('G3 超时时长的 min/max/step 元数据受生成器维护', clientBlock.split('\n').some(line => line.includes('"key":"modelProbeTimeoutSeconds"') && line.includes('"min":1,"max":30,"step":1')))
  check('G3 客户端生成区两模型字段为动态下拉', ['plannerModel', 'otherAgentModel'].every((key) => clientBlock.includes('"key":"' + key + '","control":"model-select"')))
  let clientCompileError = null
  try { new Script(generatedClientText, { filename: clientOutputPath }) } catch (error) { clientCompileError = error instanceof Error ? error.message : String(error) }
  const clientCompiled = clientCompileError === null
  check('G3 最终 client JS 可编译' + (clientCompiled ? '' : '，异常: ' + clientCompileError), clientCompiled)
  const beforeClientCheck = snapshot(sevenPaths)
  let clientCheckError = null
  try { generatorDefaults({ ...sevenOptions, check: true }) } catch (error) { clientCheckError = error }
  check('G3 七产物 --check 零写且 bytes/mtime 不变' + (clientCheckError === null ? '' : '，异常: ' + String(clientCheckError?.message || clientCheckError)), clientCheckError === null && JSON.stringify(beforeClientCheck) === JSON.stringify(snapshot(sevenPaths)))
  writeFileSync(clientOutputPath, 'STALE-CLIENT', 'utf8')
  let staleError = null
  try { generatorDefaults({ ...sevenOptions, check: true }) } catch (error) { staleError = error }
  check('G3 client --check 过期非零且保留 sentinel', staleError !== null && readFileSync(clientOutputPath, 'utf8') === 'STALE-CLIENT')
  rmSync(clientOutputPath, { force: true })
  let missingClientError = null
  try { generatorDefaults({ ...sevenOptions, check: true }) } catch (error) { missingClientError = error }
  check('G3 client --check 缺失非零且不写回', missingClientError !== null && !existsSync(clientOutputPath))
  generatorDefaults(sevenOptions)
  const missingOutputs = [sevenPaths[0], sevenPaths[3]]
  const staleOutputs = [sevenPaths[1], sevenPaths[6]]
  for (const path of missingOutputs) rmSync(path)
  for (const [index, path] of staleOutputs.entries()) writeFileSync(path, 'G3-STALE-' + index)
  const checkSnapshot = () => [
    ...sevenPaths.map((path) => existsSync(path) ? snapshot([path])[0] : { path, missing: true }),
    ...[outputDir, roleDefinitionDir].map((path) => ({ path, children: readdirSync(path).sort(), mtimeMs: statSync(path).mtimeMs })),
  ]
  const mixedBefore = JSON.stringify(checkSnapshot())
  let mixedError = null
  try { generatorDefaults({ ...sevenOptions, check: true }) } catch (error) { mixedError = error }
  const mixedExpected = [
    ['missing', 'generated output', sevenPaths[0]],
    ['out-of-date', 'generated preset definition', sevenPaths[1]],
    ['missing', 'generated role definition ' + ROLE_IDS[1], sevenPaths[3]],
    ['out-of-date', 'generated client', sevenPaths[6]],
  ]
  check('G3 两缺失两过期同轮按路径/标签汇总且源错误保留', mixedError instanceof AggregateError
    && mixedError.cause?.code === 'TARGET_MISSING'
    && JSON.stringify(mixedError.problems.map(({ kind, label, path }) => [kind, label, path])) === JSON.stringify(mixedExpected))
  check('G3 混合缺件/过期检查不写文件、目录或 mtime', mixedBefore === JSON.stringify(checkSnapshot()))
  generatorDefaults(sevenOptions)
  const repoClientPath = join(REPO_ROOT, 'lib/client.js')
  const repoClientBefore = snapshot([repoClientPath])
  const customNoClientSource = join(g3ClientFixture, 'custom-source.yml')
  const customNoClientOutput = join(g3ClientFixture, 'custom-output.js')
  const customNoClientText = ['- id: extra-plan', '  config:', '    anchoredBootstrap: true', '    creativeMode: false', '    runcodeCatchGate: false', '    crossProviderPlannerModel: false', '    plannerModel: deepseek-v4-pro', "    otherAgentModel: ''", "    plannerReasoningEffort: ''", "    otherAgentReasoningEffort: ''", '    exploreBudget: 18', '    modelProbeTimeoutSeconds: 3', '    plannerPromptSuffix: plain-suffix', '    reviewerUsesPlannerModel: false', '- id: tool-web', '  config:', '    fetch: true', '- id: tool-executor-native', "  name: '@deepseek-ai/dsh-tool-executor-native'", ''].join('\n')
  writeFileSync(customNoClientSource, customNoClientText, 'utf8')
  generatorDefaults({ sourcePath: customNoClientSource, outputPath: customNoClientOutput, definitionOutputPath: null, roleDefinitionDir: null })
  check('G3 自定义 source/output 未显式 client 时不写仓库 client', JSON.stringify(repoClientBefore) === JSON.stringify(snapshot([repoClientPath])) && existsSync(customNoClientOutput))
  const clientVariants = [
    ['missing-begin', clientSource.replace('// BEGIN GENERATED SETTINGS FIELDS\n', '')],
    ['missing-end', clientSource.replace('// END GENERATED SETTINGS FIELDS\n', '')],
    ['missing-both', clientSource.replace('// BEGIN GENERATED SETTINGS FIELDS\n', '').replace('// END GENERATED SETTINGS FIELDS\n', '')],
    ['duplicate-begin', clientSource.replace('// BEGIN GENERATED SETTINGS FIELDS', '// BEGIN GENERATED SETTINGS FIELDS\n    // BEGIN GENERATED SETTINGS FIELDS')],
    ['reverse-markers', clientSource.replace('// BEGIN GENERATED SETTINGS FIELDS', '__BEGIN__').replace('// END GENERATED SETTINGS FIELDS', '// BEGIN GENERATED SETTINGS FIELDS').replace('__BEGIN__', '// END GENERATED SETTINGS FIELDS')],
  ]
  for (const [label, variant] of clientVariants) {
    const variantSource = join(g3ClientFixture, label + '.js')
    const variantOutput = join(g3ClientFixture, label + '.out.js')
    writeFileSync(variantSource, variant, 'utf8')
    writeFileSync(variantOutput, 'SENTINEL-' + label, 'utf8')
    let variantError = null
    try { generatorDefaults({ ...sevenOptions, clientSourcePath: variantSource, clientOutputPath: variantOutput }) } catch (error) { variantError = error }
    check('G3 client 标记异常 ' + label + ' 失败且不覆盖 sentinel', variantError !== null && readFileSync(variantOutput, 'utf8') === 'SENTINEL-' + label)
  }
  const setSentinels = (prefix) => { for (const [index, path] of sevenPaths.entries()) writeFileSync(path, prefix + '-' + String(index), 'utf8') }
  const outputSnapshot = (includeMtime = false) => snapshot(sevenPaths, includeMtime)
  // 七产物逐路径暂存故障：按目标路径注入，不绑定实现 copy 次数。
  for (const target of sevenPaths) {
    setSentinels('SEVEN-STAGE')
    const before = outputSnapshot()
    let stageError = null
    try { generatorDefaults({ ...sevenOptions, fsOps: { writeFileSync(...args) { if (String(args[0]).startsWith(target + '.tmp-')) throw new Error('stage-' + target); return writeFileSync(...args) } } }) } catch (error) { stageError = error }
    check('G3 七产物逐路径暂存失败恢复 ' + target.split('\\').at(-1), stageError !== null && JSON.stringify(before) === JSON.stringify(outputSnapshot()) && publishAuxiliaryForTest(g3ClientFixture).length === 0)
  }
  // 七产物逐路径 rename 故障：目标存在时恢复旧字节。
  for (const target of sevenPaths) {
    setSentinels('SEVEN-RENAME')
    const before = outputSnapshot()
    let renameError = null
    try { generatorDefaults({ ...sevenOptions, fsOps: { renameSync(...args) { if (resolve(args[1]) === resolve(target)) throw new Error('rename-' + target); return renameSync(...args) } } }) } catch (error) { renameError = error }
    check('G3 七产物逐路径 rename 失败恢复 ' + target.split('\\').at(-1), renameError !== null && JSON.stringify(before) === JSON.stringify(outputSnapshot()) && publishAuxiliaryForTest(g3ClientFixture).length === 0)
  }
  rmSync(outputDir, { recursive: true, force: true })
  let absentError = null
  const absentTarget = sevenPaths[3]
  try { generatorDefaults({ ...sevenOptions, fsOps: { renameSync(...args) { if (resolve(args[1]) === resolve(absentTarget)) throw new Error('rename-absent-' + absentTarget); return renameSync(...args) } } }) } catch (error) { absentError = error }
  check('G3 七产物目标原先缺席时失败保持全缺席', absentError !== null && sevenPaths.every((path) => !existsSync(path)) && publishAuxiliaryForTest(g3ClientFixture).length === 0)
  mkdirSync(outputDir, { recursive: true })
  generatorDefaults(sevenOptions)
  setSentinels('SEVEN-RECOVERY')
  let recoveryError = null
  const recoveryRenameTarget = sevenPaths[2]
  const recoveryCopyTarget = sevenPaths[1]
  try { generatorDefaults({ ...sevenOptions, fsOps: {
    copyFileSync(...args) { if (resolve(args[1]) === resolve(recoveryCopyTarget)) throw new Error('seven-restore-copy'); return copyFileSync(...args) },
    renameSync(...args) { if (resolve(args[1]) === resolve(recoveryRenameTarget)) throw new Error('seven-rename-recovery'); return renameSync(...args) },
  } }) } catch (error) { recoveryError = error }
  check('G3 七产物恢复失败保留首错/恢复错/备份路径', recoveryError !== null && recoveryError.message.includes('seven-rename-recovery') && recoveryError.message.includes('seven-restore-copy') && recoveryError.message.includes('恢复失败') && recoveryError.message.includes('残留/备份路径') && publishAuxiliaryForTest(g3ClientFixture).some((path) => path.includes('.bak-')))
  check('G3 恢复失败未提交且残留列表等于独立目录枚举', recoveryError?.committed === false
    && JSON.stringify(recoveryError.remainingPaths.slice().sort()) === JSON.stringify(publishAuxiliaryForTest(g3ClientFixture).sort()))

  const cleanupDir = join(g3ClientFixture, 'committed-cleanup')
  const cleanupRoles = join(cleanupDir, 'roles')
  const cleanupPaths = [join(cleanupDir, 'defaults.js'), join(cleanupDir, 'definition.yml'),
    ...ROLE_IDS.map((roleId) => roleDefinitionFile(roleId, cleanupRoles)), join(cleanupDir, 'client.js')]
  const cleanupOptions = { ...sevenOptions, outputPath: cleanupPaths[0], definitionOutputPath: cleanupPaths[1],
    roleDefinitionDir: cleanupRoles, clientOutputPath: cleanupPaths[6] }
  generatorDefaults(cleanupOptions)
  const committedBytes = snapshot(cleanupPaths, false)
  for (const path of cleanupPaths) writeFileSync(path, 'G3-OLD-COMMIT')
  const cleanupCause = new Error('g3-only-backup-unlink')
  let cleanupError = null
  let retained
  let restoreAttempts = 0
  try { generatorDefaults({ ...cleanupOptions, fsOps: {
    copyFileSync(from, ...args) {
      if (from.includes('.bak-')) restoreAttempts += 1
      return copyFileSync(from, ...args)
    },
    unlinkSync(path) {
      if (path.startsWith(cleanupPaths[1] + '.bak-')) { retained = path; throw cleanupCause }
      return rmSync(path)
    },
  } }) } catch (error) { cleanupError = error }
  check('G3 已提交清理异常保留七份新字节且不执行回滚', cleanupError?.committed === true && cleanupError.stage === '清理'
    && cleanupError.rollbackErrors.length === 0 && restoreAttempts === 0
    && JSON.stringify(committedBytes) === JSON.stringify(snapshot(cleanupPaths, false)))
  check('G3 清理首错不重复且仅报告确实残留的备份', cleanupError?.cause === cleanupCause
    && cleanupError.message.split(cleanupCause.message).length === 2 && !/发布失败|恢复失败/.test(cleanupError.message)
    && cleanupError.cleanupErrors.length === 1 && cleanupError.unverifiedPaths.length === 0
    && JSON.stringify(cleanupError.remainingPaths) === JSON.stringify([retained])
    && JSON.stringify(publishAuxiliaryForTest(cleanupDir)) === JSON.stringify([retained]))
} finally {
  rmSync(g3ClientFixture, { recursive: true, force: true })
}
function publishAuxiliaryForTest(root) {
  if (!existsSync(root)) return []
  const out = []
  const visit = (dir) => { for (const entry of readdirSync(dir, { withFileTypes: true })) { const path = join(dir, entry.name); if (entry.isDirectory()) visit(path); else if (entry.name.includes('.tmp-') || entry.name.includes('.bak-')) out.push(path) } }
  visit(root)
  return out
}

// G5 任务11：六产物真实暂存/发布/有限回滚夹具；所有输出只在临时 fixture，作者源与仓库生成物不写。
const g5PublishFixture = makeFixtureDir({ label: 'runtime-publish-g5' }).root
try {
  const outputDir = join(g5PublishFixture, 'outputs')
  const outputPath = join(outputDir, 'preset-defaults.generated.js')
  const definitionOutputPath = join(outputDir, 'preset-definition.generated.yml')
  const roleDefinitionDir = join(outputDir, 'roles')
  const rolePaths = ROLE_IDS.map((roleId) => roleDefinitionFile(roleId, roleDefinitionDir))
  const publishPaths = [outputPath, definitionOutputPath, ...rolePaths]
  const publishOptions = { sourcePath: file, outputPath, metaSourcePath: presetFile, definitionOutputPath, roleDefinitionDir }
  let initialError = null
  try { generatorDefaults(publishOptions) } catch (error) { initialError = error }
  check('G5 临时 fixture 正常生成完整六产物' + (initialError === null ? '' : '，异常: ' + String(initialError?.message || initialError)), initialError === null && publishPaths.every((path) => existsSync(path)))
  const initialPublishSnapshot = snapshot(publishPaths)
  let checkError = null
  try { generatorDefaults({ ...publishOptions, check: true }) } catch (error) { checkError = error }
  check('G5 check=true 六产物字节/mtime不变且无辅助残留' + (checkError === null ? '' : '，异常: ' + String(checkError?.message || checkError)), checkError === null && JSON.stringify(initialPublishSnapshot) === JSON.stringify(snapshot(publishPaths)) && publishAuxiliaryForTest(g5PublishFixture).length === 0)

  // 用不同于新渲染内容的旧字节，避免遗漏恢复时仍因新旧相同而通过。
  for (const [index, path] of publishPaths.entries()) writeFileSync(path, 'ORIGINAL-G5-SENTINEL-' + index + '\n', 'utf8')
  const sentinelSnapshot = snapshot(publishPaths, false)
  check('G5 六份旧哨兵彼此不同且不同于新生成内容', new Set(sentinelSnapshot.map((item) => item.sha256)).size === 6 && sentinelSnapshot.every((item, index) => item.sha256 !== initialPublishSnapshot[index].sha256))
  const stageBefore = snapshot(publishPaths, false)
  let stageError = null
  let stageWrites = 0
  try {
    generatorDefaults({ ...publishOptions, fsOps: {
      writeFileSync(...args) {
        stageWrites += 1
        if (stageWrites === 2) throw new Error('stage-two')
        return writeFileSync(...args)
      },
    } })
  } catch (error) { stageError = error }
  check('G5 第二产物暂存失败保留首错/阶段且恢复全部旧字节', stageError !== null && stageError.message.includes('stage-two') && stageError.message.includes('阶段=暂存第2') && JSON.stringify(stageBefore) === JSON.stringify(snapshot(publishPaths, false)) && publishAuxiliaryForTest(g5PublishFixture).length === 0)

  const renameBefore = snapshot(publishPaths, false)
  let renameError = null
  let renameCount = 0
  try {
    generatorDefaults({ ...publishOptions, fsOps: {
      renameSync(...args) {
        renameCount += 1
        if (renameCount === 3) throw new Error('rename-third')
        return renameSync(...args)
      },
    } })
  } catch (error) { renameError = error }
  check('G5 第三产物发布失败保留首错/阶段并恢复全部旧字节', renameError !== null && renameError.message.includes('rename-third') && renameError.message.includes('阶段=发布第3') && JSON.stringify(renameBefore) === JSON.stringify(snapshot(publishPaths, false)) && publishAuxiliaryForTest(g5PublishFixture).length === 0)

  rmSync(outputDir, { recursive: true, force: true })
  let absentError = null
  let absentRenameCount = 0
  try {
    generatorDefaults({ ...publishOptions, fsOps: {
      renameSync(...args) {
        absentRenameCount += 1
        if (absentRenameCount === 3) throw new Error('rename-third-absent')
        return renameSync(...args)
      },
    } })
  } catch (error) { absentError = error }
  check('G5 原先缺席目标发布失败保留缺席状态且无辅助残留', absentError !== null && absentError.message.includes('rename-third-absent') && publishPaths.every((path) => !existsSync(path)) && publishAuxiliaryForTest(g5PublishFixture).length === 0)

  rmSync(outputDir, { recursive: true, force: true })
  generatorDefaults(publishOptions)
  let recoveryError = null
  const recoveryRenameTarget = rolePaths[2]
  const recoveryCopyTarget = rolePaths[1]
  try {
    generatorDefaults({ ...publishOptions, fsOps: {
      copyFileSync(...args) {
        if (resolve(args[1]) === resolve(recoveryCopyTarget)) throw new Error('restore-copy')
        return copyFileSync(...args)
      },
      renameSync(...args) {
        if (resolve(args[1]) === resolve(recoveryRenameTarget)) throw new Error('rename-third-recovery')
        return renameSync(...args)
      },
    } })
  } catch (error) { recoveryError = error }
  const recoveryAuxiliary = publishAuxiliaryForTest(g5PublishFixture)
  check('G5 恢复再次失败非成功且保留首错/恢复错/备份路径', recoveryError !== null && recoveryError.message.includes('rename-third-recovery') && recoveryError.message.includes('恢复失败') && recoveryError.message.includes('restore-copy') && recoveryError.message.includes('残留/备份路径') && recoveryAuxiliary.some((path) => path.includes('.bak-')))
} finally {
  rmSync(g5PublishFixture, { recursive: true, force: true })
}

const planRow = subagentRows.find((row) => row.config && row.config.toolName === 'subagent_plan')
const pluginRow = all.find((row) => row.name === 'dsh-extra-plan')
// plannerModel 允许置空（空串 = 继承主会话模型）；键存在且为 string 即合法，
// 不再要求非空（禁止项：空串误报为配置缺失回填资产默认）。
const plannerModelRaw = pluginRow !== undefined && pluginRow.config ? pluginRow.config.plannerModel : undefined
const plannerModel = typeof plannerModelRaw === 'string' ? plannerModelRaw : ''
if (planRow !== undefined && typeof plannerModelRaw === 'string') {
  pass += 1
  if (!COMPACT) console.log('PASS  subagent_plan 行存在、plannerModel 键为 string（=' + (plannerModel === '' ? '空串=继承主会话模型' : plannerModel) + '）')
} else {
  fail += 1
  console.log('FAIL  subagent_plan 行或 plannerModel 键缺失（须为 string，可为空串）')
}
if (pluginRow !== undefined && pluginRow.config && pluginRow.config.creativeMode === false && pluginRow.config.crossProviderPlannerModel === false && pluginRow.config.otherAgentModel === '' && pluginRow.config.anchoredBootstrap === true && typeof pluginRow.config.plannerPromptSuffix === 'string') {
  pass += 1
  if (!COMPACT) console.log('PASS  extra-plan 插件行 config 完整（anchoredBootstrap/creativeMode、plannerPromptSuffix 存在）')
} else {
  fail += 1
  console.log('FAIL  extra-plan 插件行 config 缺失')
}


// T1 禁止项：本修复走宿主 patch（核心包 cordis.patch.yml 补
// cordis-host-runner 行），资产预设的 tool-cordis 行必须逐字未变（仅 id + name 两行、无 config）。
const toolCordisRow = all.find((row) => row.id === 'tool-cordis')
const toolCordisTextRe = /- id: tool-cordis\n  name: '@deepseek-ai\/dsh-tool-cordis'(?:\n|$)/
if (toolCordisRow !== undefined && toolCordisRow.name === '@deepseek-ai/dsh-tool-cordis' && toolCordisRow.config === undefined
  && toolCordisTextRe.test(agentText)) {
  pass += 1
  if (!COMPACT) console.log('PASS  T1 资产预设 tool-cordis 行逐字未变（仅 id+name 两行、无 config）')
} else {
  fail += 1
  console.log('FAIL  T1 资产预设 tool-cordis 行被改动或形状不符')
}
// 结构化核对（不依赖 agent.cordis.yml 的注释原文）：静态集合恰为宿主真实单名只读工具 cordis_inspect、
// tool-cordis 行不带 config、且任何 deny 清单都不列已不存在的执行口 cordis_run
// （deny 未知名会让宿主 tools.restrict() 抛错）。
const denyHasCordisRun = all.some((row) => row.config !== null && typeof row.config === 'object'
  && Array.isArray(row.config.deny) && row.config.deny.includes('cordis_run'))
const toolCordisRowStructural = toolCordisRow !== undefined && toolCordisRow.config === undefined
if (cordisTools.length === 1 && cordisTools[0] === 'cordis_inspect'
  && toolCordisRowStructural && denyHasCordisRun === false) {
  pass += 1
  if (!COMPACT) console.log('PASS  Cordis 静态集合恰有 1 项只读工具、不含执行口，且 deny 清单未列 cordis_run')
} else {
  fail += 1
  console.log('FAIL  Cordis 静态集合不是 1 项、形状不符或 deny 列了执行口')
}

// T1 主 definition executor 行：行身份由 id+name 同源承载、不带 config；同 scope 只允许一行（呈现模式由行身份派生）。
const executorRowNames = Object.fromEntries(['native', 'ptc'].map((mode) => [HOST_ROW_IDS.toolPresentationMode[mode], EXECUTOR_TOOL_NAME_PREFIX + mode]))
const executorRows = all.filter((row) => Object.prototype.hasOwnProperty.call(executorRowNames, row.id))
const executorRowsActual = JSON.stringify(executorRows.map((row) => ({ id: row.id, name: row.name, config: row.config })))
if (executorRows.length === 1) {
  pass += 1
  if (!COMPACT) console.log('PASS  T1 主 definition executor 行恰一行（native/ptc 合计）')
} else {
  fail += 1
  console.log('FAIL  T1 主 definition executor 行应恰一行（期望 1），实际 ' + executorRows.length + ' 行: ' + executorRowsActual)
}
if (executorRows.length === 1 && executorRows[0].name === executorRowNames[executorRows[0].id]) {
  pass += 1
  if (!COMPACT) console.log('PASS  T1 主 definition executor 行 id 与 name 同源')
} else {
  fail += 1
  console.log('FAIL  T1 主 definition executor 行 id/name 不同源（期望 name = executorRowNames[id]），实际: ' + executorRowsActual)
}
// 跨处守护：executor 行 id/name 三处同源（settings-contract 声明真源、settings-contract 的 MODE_BY_ROW_ID 派生映射、生成器派生单行）。
const assetExecutorId = executorRows.length === 1 ? executorRows[0].id : ''
const idsAgree = assetExecutorId !== ''
  && assetExecutorId === HOST_ROW_IDS.toolPresentationMode.native
  && ['native', 'ptc'].every((mode) => ROLE_LAST_ROW_BY_MODE[mode].id === HOST_ROW_IDS.toolPresentationMode[mode]
    && MODE_BY_ROW_ID[HOST_ROW_IDS.toolPresentationMode[mode]] === mode)
if (idsAgree) { pass += 1; if (!COMPACT) console.log('PASS  executor 行 id 三方同源（资产行、声明常量、派生映射）') } else { fail += 1; console.log('FAIL  executor 行 id 三方不同源（资产行、声明常量、派生映射）') }
const namesAgree = ['native', 'ptc'].every((mode) => ROLE_LAST_ROW_BY_MODE[mode].name === EXECUTOR_TOOL_NAME_PREFIX + mode)
if (namesAgree) { pass += 1; if (!COMPACT) console.log('PASS  executor 行 name 派生同源') } else { fail += 1; console.log('FAIL  executor 行 name 派生不同源') }
if (executorRows.length === 1 && executorRows[0].config === undefined) {
  pass += 1
  if (!COMPACT) console.log('PASS  T1 主 definition executor 行不带 config')
} else {
  fail += 1
  console.log('FAIL  T1 主 definition executor 行应无 config（期望 undefined），实际: ' + executorRowsActual)
}

// 四组负例走实际运行时 parser；替换非 group 行，保持顶层、四组及 YAML 标签。
const { dump } = createRequire(import.meta.url)('js-yaml')
let healthyDefinition = null
let healthyDefinitionError = null
try { healthyDefinition = parsePresetDefinition(definitionGeneratedText) } catch (error) { healthyDefinitionError = error instanceof Error ? error.message : String(error) }
if (healthyDefinitionError !== null) {
  check('T1 runtime parser 健康夹具准备失败（definition 不可解析）: ' + healthyDefinitionError, false)
} else {
  const executorIds = HOST_ROW_IDS.toolPresentationMode
  const executorRowFor = (mode) => ({ id: executorIds[mode], name: executorRowNames[executorIds[mode]] })
  const originalIndex = healthyDefinition.plugins.findIndex((row) => row.id === executorIds.native)
  const otherIndex = healthyDefinition.plugins.findIndex((row) => row.id === 'tool-cordis')
  const parseFixture = (definition) => parsePresetDefinition(dump(definition, { schema: YAML_SCHEMA, noRefs: true }))
  const healthyPtc = structuredClone(healthyDefinition)
  healthyPtc.plugins[originalIndex] = executorRowFor('ptc')
  check('T1 runtime parser accepts healthy native and ptc', [healthyDefinition, parseFixture(healthyPtc)].every((definition, index) => {
    const found = pluginRows(definition.plugins).filter((row) => Object.hasOwn(executorRowNames, row.id))
    return found.length === 1 && isDeepStrictEqual(found[0], executorRowFor(index === 0 ? 'native' : 'ptc'))
  }))
  for (const [label, modes, native, ptc] of [['zero', [], 0, 0], ['native+native', ['native', 'native'], 2, 0], ['ptc+ptc', ['ptc', 'ptc'], 0, 2], ['native+ptc', ['native', 'ptc'], 1, 1]]) {
    const fixture = structuredClone(healthyDefinition)
    fixture.plugins[originalIndex] = modes.length === 0 ? { id: 'fixture-non-executor', name: '@deepseek-ai/dsh-persona' } : executorRowFor(modes[0])
    if (modes.length === 2) fixture.plugins[otherIndex] = executorRowFor(modes[1])
    let message
    try { parseFixture(fixture) } catch (error) { message = error.message }
    check('T1 runtime parser rejects ' + label + ' with actual executor count', fixture.plugins.length === healthyDefinition.plugins.length && fixture.plugins.filter((row) => row.group === true).length === healthyDefinition.plugins.filter((row) => row.group === true).length && message === 'preset definition extra-plan 必须恰有一条执行器行：实际 ' + modes.length + '（native=' + native + '，ptc=' + ptc + '）')
  }
}

// S2：宿主 runtime 包不得进入 dependencies；只能由 peerDependencies 声明。
// dsh/dsh-llm 的双精确声明是版本门控，不等价于实机兼容结论。
const pluginPkgFile = join(REPO_ROOT, 'package.json')
let pluginPkg
try { pluginPkg = JSON.parse(readFileSync(pluginPkgFile, 'utf8')) } catch { pluginPkg = undefined }
const asRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {}
const pluginDeps = pluginPkg !== undefined ? asRecord(pluginPkg.dependencies) : {}
const pluginPeers = pluginPkg !== undefined ? asRecord(pluginPkg.peerDependencies) : {}
const hostLeaks = Object.keys(pluginDeps).filter((name) => name.startsWith('@deepseek-ai/'))
check('S2 dependencies 不含 @deepseek-ai/* 宿主包（profile 不得出现第二份宿主副本）'
  + (hostLeaks.length > 0 ? '，实际: ' + hostLeaks.join(', ') : ''),
  pluginPkg !== undefined && hostLeaks.length === 0)
check('S2 engines.dsh 与三项 @deepseek-ai peer 同值双精确声明；schemastery peer 单独校验',
  pluginPeers['@deepseek-ai/dsh'] === TARGET_PEER_RANGE
  && pluginPeers['@deepseek-ai/dsh-llm'] === TARGET_PEER_RANGE
  && pluginPeers['@deepseek-ai/dsh-agent-preset'] === TARGET_PEER_RANGE
  && pluginPkg?.engines?.dsh === TARGET_PEER_RANGE)
check('S2 peerDependencies 不使用 caret/compatibility 豁免，且两个版本仍由宿主供给，schemastery 仍由宿主供给',
  typeof pluginPeers['@deepseek-ai/schemastery'] === 'string' && pluginPeers['@deepseek-ai/schemastery'] !== '' &&
  !String(pluginPeers['@deepseek-ai/dsh']).includes('^') && !String(pluginPeers['@deepseek-ai/dsh-llm']).includes('^'))

const semanticPositiveCases = Object.freeze([
  { label: 'DSH_TARGET_040_RC2', version: '0.4.0-rc.2' },
  { label: 'DSH_TARGET_040_RC1', version: '0.4.0-rc.1' },
])
// 紧邻的其它 RC、正式版、后续补丁及更旧历史版均为独立负例。
const semanticNegativeCases = Object.freeze([
  { label: 'DSH_BOUNDARY_RC0', version: '0.4.0-rc.0' },
  { label: 'DSH_BOUNDARY_RC3', version: '0.4.0-rc.3' },
  { label: 'DSH_BOUNDARY_RELEASE', version: '0.4.0' },
  { label: 'DSH_BOUNDARY_PATCH', version: '0.4.1' },
  { label: 'DSH_HISTORICAL_030_RC1', version: '0.3.0-rc.1' },
  { label: 'DSH_HISTORICAL_030_RC2', version: '0.3.0-rc.2' },
  { label: 'DSH_HISTORICAL_030_RC3', version: '0.3.0-rc.3' },
  { label: 'DSH_HISTORICAL_030_RC4', version: '0.3.0-rc.4' },
  { label: 'DSH_HISTORICAL_030_RC5', version: '0.3.0-rc.5' },
  { label: 'DSH_HISTORICAL_022_RC0', version: '0.2.2-rc.0' },
  { label: 'DSH_HISTORICAL_022_RC6', version: '0.2.2-rc.6' },
  { label: 'DSH_HISTORICAL_022_RELEASE', version: '0.2.2' },
  { label: 'DSH_HISTORICAL_022_RC1', version: '0.2.2-rc.1' },
  { label: 'DSH_HISTORICAL_022_RC2', version: '0.2.2-rc.2' },
  { label: 'DSH_HISTORICAL_022_RC3', version: '0.2.2-rc.3' },
  { label: 'DSH_HISTORICAL_022_RC4', version: '0.2.2-rc.4' },
  { label: 'DSH_HISTORICAL_022_RC5', version: '0.2.2-rc.5' },
  { label: 'DSH_OLD_RC', version: '0.2.1-rc.5' },
  { label: 'DSH_OLD_RELEASE', version: '0.2.1' },
  ...LEGACY_HOST_VERSIONS.map((version) => ({ label: 'DSH_LEGACY_HOST', version })),
])
let semanticSemver = null
if (DSH_INSTALL_ROOT === null || targetDsh === null || targetDshLlm === null) {
  skipped += 1
  console.log('SKIP  {"scope":"HOST-VERSION","reason":"DSH_INSTALL_ROOT 未提供完整 dsh/dsh-llm manifests，未伪造宿主结论"}')
} else {
  let semver = null
  const semverRequireCandidates = [join(DSH_INSTALL_ROOT, 'package.json'), targetDshManifestPath].filter((path) => typeof path === 'string')
  for (const manifestPath of semverRequireCandidates) {
    try { semver = createRequire(manifestPath)('semver'); if (semver !== null) break } catch {}
  }
  semanticSemver = semver
  // 版本门按声明范围判定宿主是否被支持。
  const declaredDsh = typeof pluginPeers['@deepseek-ai/dsh'] === 'string' ? pluginPeers['@deepseek-ai/dsh'] : ''
  const declaredLlm = typeof pluginPeers['@deepseek-ai/dsh-llm'] === 'string' ? pluginPeers['@deepseek-ai/dsh-llm'] : ''
  check('S2 语义门：HOST 真实 dsh/dsh-llm manifests 同版且落在声明范围（' + declaredDsh + ' / ' + declaredLlm + '）',
    semver !== null && declaredDsh !== '' && declaredLlm !== '' && targetDshVersion === targetDshLlmVersion
    && semver.satisfies(targetDshVersion, declaredDsh, { includePrerelease: true })
    && semver.satisfies(targetDshLlmVersion, declaredLlm, { includePrerelease: true }))
  check('S2 语义门拒绝旧版声明范围',
    semver !== null && declaredDsh !== '' && declaredLlm !== ''
    && LEGACY_HOST_VERSIONS.every((version) => !semver.satisfies(version, declaredDsh, { includePrerelease: true }) && !semver.satisfies(version, declaredLlm, { includePrerelease: true })))
}
if (semanticSemver === null) {
  skipped += 1
  console.log('SKIP  {"scope":"VERSION-BOUNDARY","reason":"无可用 semver 宿主上下文，未伪造 两个目标正例/相邻版本负例结论"}')
} else {
  // 正例只保留当前声明的两个精确版本；边界与历史负例表独立维护，不从产品range反推expected。
  for (const positive of semanticPositiveCases) {
    check('S2 ' + positive.label + ' ' + positive.version + ' 正例落在双精确声明', semanticSemver.satisfies(positive.version, TARGET_PEER_RANGE, { includePrerelease: true }))
  }
  check('S2 不在双精确声明内的边界/历史版本均被拒绝', semanticNegativeCases.every(({ version }) => !semanticSemver.satisfies(version, TARGET_PEER_RANGE, { includePrerelease: true })) && ['0.4.0-rc.0', '0.4.0'].every((version) => !semanticSemver.satisfies(version, TARGET_PEER_RANGE, { includePrerelease: true })))
}

const appBootManifestPath = targetManifestPath('dsh-app-boot')
const appBootEntry = appBootManifestPath === null ? null : join(dirname(appBootManifestPath), 'lib', 'index.js')
let appBoot = null
let appBootLoadError = null
if (appBootEntry !== null && existsSync(appBootEntry)) {
  try { appBoot = await import(pathToFileURL(appBootEntry).href) } catch (error) { appBootLoadError = error }
}
if (typeof appBoot?.evaluatePluginCompatibility === 'function' && targetDsh !== null && targetDshLlm !== null && targetDshVersion !== '缺失') {
  const noExemptions = Object.freeze({})
  const sourceRootRuntimeVersion = targetDshVersion
  const rootAppBootVersion = targetManifest('dsh-app-boot')?.version
  const defaultRuntimeIssue = appBoot.evaluatePluginCompatibility(packageJson, noExemptions)
  check('S2 实际依赖前缀 dsh / dsh-llm / app-boot 同版且 app-boot 默认 runtime 无豁免准入',
    sourceRootRuntimeVersion === targetDshLlmVersion && sourceRootRuntimeVersion === rootAppBootVersion && defaultRuntimeIssue === undefined)
  const actualManifests = [
    { label: 'dsh-extra-plan', manifest: packageJson },
  ]
  console.log('INFO  APP-BOOT 公开纯函数根实际dsh=' + sourceRootRuntimeVersion + '；显式纯函数runtimeVersion正例=' + semanticPositiveCases.map((entry) => entry.label + ':' + entry.version).join(','))
  for (const actual of actualManifests) {
    const engineRange = actual.manifest?.engines?.dsh
    for (const positive of semanticPositiveCases) {
      const issue = appBoot.evaluatePluginCompatibility(actual.manifest, noExemptions, positive.version)
      if (!COMPACT) console.log('APP_BOOT_POSITIVE_CASE ' + JSON.stringify({ manifest: actual.label, name: actual.manifest.name, version: actual.manifest.version, label: positive.label, runtimeVersion: positive.version, sourceRootRuntimeVersion, issue }))
      check('S2 ' + positive.label + ' app-boot正例无豁免 ' + actual.label + ' runtime=' + positive.version + '（根实际=' + sourceRootRuntimeVersion + '）返回undefined', issue === undefined)
    }
    for (const negative of semanticNegativeCases) {
      const issue = appBoot.evaluatePluginCompatibility(actual.manifest, noExemptions, negative.version)
      if (!COMPACT) console.log('APP_BOOT_NEGATIVE_ISSUE ' + JSON.stringify({ manifest: actual.label, name: actual.manifest.name, version: actual.manifest.version, label: negative.label, runtimeVersion: negative.version, sourceRootRuntimeVersion, expectedEngines: engineRange, issue }))
      const issueMatchesInput = issue !== undefined
        && issue.exempted === false
        && issue.name === actual.manifest.name
        && issue.version === actual.manifest.version
        && issue.runtimeVersion === negative.version
        && issue.requirements?.['engines.dsh'] === engineRange
      check('S2 ' + negative.label + ' app-boot负例 ' + actual.label + ' runtime=' + negative.version + ' issue与输入一致', typeof engineRange === 'string' && issueMatchesInput)
    }
  }
  // 缺陷副本：engines 只收窄至范围外的 0.4.0-rc.0，三个 DSH peer 保持当前双精确声明。
  // 与健康副本不同值，才能证明 engines 门控在 peer 满足时依旧生效。
  const enginesOutsideOnlyManifest = {
    ...packageJson,
    engines: { ...(packageJson.engines || {}), dsh: '0.4.0-rc.0' },
  }
  const enginesOutsideOnlyPeerUnion = enginesOutsideOnlyManifest.peerDependencies?.['@deepseek-ai/dsh'] === TARGET_PEER_RANGE
    && enginesOutsideOnlyManifest.peerDependencies?.['@deepseek-ai/dsh-llm'] === TARGET_PEER_RANGE
    && enginesOutsideOnlyManifest.peerDependencies?.['@deepseek-ai/dsh-agent-preset'] === TARGET_PEER_RANGE
  check('S2 缺陷副本只收窄engines到0.4.0-rc.0且peer仍为双精确目标声明', enginesOutsideOnlyManifest.engines?.dsh === '0.4.0-rc.0' && enginesOutsideOnlyPeerUnion)
  for (const positive of semanticPositiveCases) {
    const issue = appBoot.evaluatePluginCompatibility(enginesOutsideOnlyManifest, noExemptions, positive.version)
    if (!COMPACT) console.log('APP_BOOT_DEFECT_CASE ' + JSON.stringify({ manifest: 'dsh-extra-plan-engines-rc0-only', name: enginesOutsideOnlyManifest.name, version: enginesOutsideOnlyManifest.version, label: positive.label, runtimeVersion: positive.version, sourceRootRuntimeVersion, engines: enginesOutsideOnlyManifest.engines, peerDependencies: enginesOutsideOnlyManifest.peerDependencies, issue }))
    const defectExpected = issue !== undefined
      && issue.exempted === false
      && issue.name === enginesOutsideOnlyManifest.name
      && issue.version === enginesOutsideOnlyManifest.version
      && issue.runtimeVersion === positive.version
      && issue.requirements?.['engines.dsh'] === '0.4.0-rc.0'
    check('S2 缺陷副本app-boot无豁免 runtime=' + positive.version + '（engines 收窄到 0.4.0-rc.0，两个目标版本 必被拒绝）', defectExpected)
  }
} else {
  notRun += 1
  console.log('NOT-RUN  {"scope":"APP-BOOT-COMPATIBILITY","reason":"未取得显式DSH_INSTALL_ROOT下的app-boot公开evaluatePluginCompatibility、dsh/dsh-llm manifest或有效runtimeVersion，未伪造双根宿主结论"}' + (appBootLoadError === null ? '' : ' error=' + String(appBootLoadError?.message || appBootLoadError)))
}

// H1：显式测试根只在隔离自检侧 fail-closed；正例只引用显式 DSH_INSTALL_ROOT 下的当前声明范围内的同版真包（TARGET_PEER_RANGE），不把它写成实机通过。
const H1_ROOT = DSH_INSTALL_ROOT
const H1_MANIFEST_CANDIDATES = H1_ROOT === null ? [] : [
  join(H1_ROOT, 'node_modules', '@deepseek-ai', 'dsh-llm', 'package.json'),
  join(H1_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai', 'dsh-llm', 'package.json'),
]
const h1ManifestPath = H1_MANIFEST_CANDIDATES.find((path) => existsSync(path)) || null
let h1Entry = null
let h1AdapterEntry = null
let h1YamlEntry = null
let h1Llm = null
let h1Dsh = null
if (h1ManifestPath !== null) {
  try {
    const h1Require = createRequire(h1ManifestPath)
    h1Llm = JSON.parse(readFileSync(h1ManifestPath, 'utf8'))
    h1Entry = h1Require.resolve('@deepseek-ai/dsh-llm')
    try { h1AdapterEntry = h1Require.resolve('@deepseek-ai/dsh-llm-deepseek') } catch {}
    try { h1YamlEntry = h1Require.resolve('js-yaml') } catch {}
  } catch {}
  const h1DshManifestPath = [
    join(H1_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
    join(H1_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai', 'dsh', 'package.json'),
  ].find((path) => existsSync(path)) || null
  if (h1DshManifestPath !== null) {
    try { h1Dsh = JSON.parse(readFileSync(h1DshManifestPath, 'utf8')) } catch {}
  }
}
if (h1ManifestPath === null || h1Entry === null || h1AdapterEntry === null || h1YamlEntry === null || h1Llm?.version !== h1Dsh?.version || semanticSemver === null || !semanticSemver.satisfies(String(h1Llm?.version ?? ''), TARGET_PEER_RANGE, { includePrerelease: true }) || !semanticSemver.satisfies(String(h1Dsh?.version ?? ''), TARGET_PEER_RANGE, { includePrerelease: true })) {
  notRun += 1
  console.log('NOT-RUN  {"scope":"H1-DECLARED","reason":"下载根缺少可核实的当前声明版本 dsh/dsh-llm/adapter/js-yaml 真包入口或 semver 上下文不可用"}')
} else {
  const h1Fixture = makeFixtureDir({ label: 'host-h1' }).root
  const h1EmptyRoot = makeFixtureDir({ label: 'host-h1-empty' }).root
  let h1Stage = '构建 H1 主 hook 源'
  try {
    const h1HookSource = buildAsyncHookSource({
      target: '@deepseek-ai/dsh-llm',
      anchor: pathToFileURL(h1Entry).href,
      yaml: null,
      roots: [
        join(H1_ROOT, 'node_modules'),
        join(H1_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'node_modules'),
      ],
      strictRoot: H1_ROOT,
    })
    const h1HookFile = join(h1Fixture, 'hook.mjs')
    writeFileSync(h1HookFile, h1HookSource, 'utf8')
    h1Stage = '导入落盘 ESM 回放 hook（fileReplay）'
    const fileReplay = await import(pathToFileURL(h1HookFile).href + '?replay=esm')
    h1Stage = '导入序列化 data URL 回放 hook（serializedReplay）'
    const serializedReplay = await import('data:text/javascript;base64,' + Buffer.from(h1HookSource, 'utf8').toString('base64'))
    h1Stage = '构建 js-yaml 专用 hook 源'
    const h1SpecialHookSource = buildAsyncHookSource({
      target: '@deepseek-ai/dsh-llm',
      anchor: pathToFileURL(h1Entry).href,
      yaml: pathToFileURL(h1YamlEntry).href,
      roots: [
        join(H1_ROOT, 'node_modules'),
        join(H1_ROOT, 'node_modules', '@deepseek-ai', 'dsh', 'node_modules'),
      ],
      strictRoot: H1_ROOT,
    })
    h1Stage = '导入 js-yaml 专用 data URL 回放 hook（specialReplay）'
    const specialReplay = await import('data:text/javascript;base64,' + Buffer.from(h1SpecialHookSource, 'utf8').toString('base64'))
    const insideUrl = pathToFileURL(h1Entry).href
    const workspacePlannerUrl = pathToFileURL(join(REPO_ROOT, 'lib', 'planner-budget.js')).href
    h1Stage = '回放根内宿主 targetResult（@deepseek-ai/dsh-llm）'
    const targetResult = await serializedReplay.resolve('@deepseek-ai/dsh-llm', {}, async () => ({ url: workspacePlannerUrl }))
    h1Stage = '回放根内适配器 adapterResult（@deepseek-ai/dsh-llm-deepseek）'
    const adapterResult = await serializedReplay.resolve('@deepseek-ai/dsh-llm-deepseek', {}, async () => ({ url: workspacePlannerUrl }))
    h1Stage = '回放 js-yaml 专用 jsYamlSpecialResult'
    const jsYamlSpecialResult = await specialReplay.resolve('js-yaml', {}, async () => ({ url: workspacePlannerUrl }))
    h1Stage = '回放 node: 透传 nativeResult'
    const nativeResult = await serializedReplay.resolve('node:fs', {}, async () => ({ url: 'node:fs' }))
    h1Stage = '回放工作区相对路径 workspaceRelativeResult'
    const workspaceRelativeResult = await serializedReplay.resolve('../../lib/planner-budget.js', {}, async () => ({ url: workspacePlannerUrl }))
    h1Stage = '回放工作区 file URL workspaceFileResult'
    const workspaceFileResult = await serializedReplay.resolve(workspacePlannerUrl, {}, async () => ({ url: workspacePlannerUrl }))
    h1Stage = '回放根内宿主 hostNativeResult'
    const hostNativeResult = await serializedReplay.resolve('@deepseek-ai/host-native', {}, async () => ({ url: insideUrl }))
    let jsYamlMissingRejected = false
    try { await serializedReplay.resolve('js-yaml', {}, async () => ({ url: insideUrl })) } catch { jsYamlMissingRejected = true }
    let hostOutsideRejected = false
    try { await serializedReplay.resolve('@deepseek-ai/host-native', {}, async () => ({ url: workspacePlannerUrl })) } catch { hostOutsideRejected = true }
    let jsYamlOutsideRejected = false
    try { await serializedReplay.resolve('js-yaml', {}, async () => ({ url: workspacePlannerUrl })) } catch { jsYamlOutsideRejected = true }
    let hostDataRejected = false
    try { await serializedReplay.resolve('@deepseek-ai/host-data', {}, async () => ({ url: 'data:text/javascript,export default 1' })) } catch { hostDataRejected = true }
    let hostNoUrlRejected = false
    try { await serializedReplay.resolve('@deepseek-ai/host-no-url', {}, async () => ({})) } catch { hostNoUrlRejected = true }
    let missingRejected = false
    try { await serializedReplay.resolve('@deepseek-ai/not-in-root', {}, async () => ({ url: workspacePlannerUrl })) } catch { missingRejected = true }
    check('H1 ESM/序列化回放：工作区relative/file与node:透传、根内host/adapter/js-yaml专门路径放行、根外host拒绝、缺 js-yaml 明确拒绝而非走下游',
      typeof fileReplay.resolve === 'function'
      && targetResult.url === insideUrl
      && adapterResult.url === pathToFileURL(h1AdapterEntry).href
      && jsYamlSpecialResult.url === pathToFileURL(h1YamlEntry).href
      && nativeResult.url === 'node:fs'
      && workspaceRelativeResult.url === workspacePlannerUrl
      && workspaceFileResult.url === workspacePlannerUrl
      && hostNativeResult.url === insideUrl
      && jsYamlMissingRejected
      && hostOutsideRejected
      && jsYamlOutsideRejected
      && hostDataRejected
      && hostNoUrlRejected
      && missingRejected)

    const hostDepsUrl = pathToFileURL(join(REPO_ROOT, 'pe-test', '_shared', 'host-deps.mjs')).href
    const plannerBudgetUrl = pathToFileURL(join(REPO_ROOT, 'lib', 'planner-budget.js')).href
    const childCode = [
      'import { registerHostDeps } from ' + JSON.stringify(hostDepsUrl) + ';',
      'await registerHostDeps();',
      'await import(' + JSON.stringify(plannerBudgetUrl) + ');',
    ].join('\n')
    h1Stage = 'H1 子进程显式缺根负例'
    // 用工作区文件接收 stderr，不依赖受限 Windows 环境中的管道。
    const stderrPath = join(h1Fixture, 'negative.stderr.log')
    const stderrFd = openSync(stderrPath, 'wx')
    let negativeChild
    try {
      negativeChild = spawnSync(process.execPath, ['--input-type=module', '-e', childCode], {
        cwd: REPO_ROOT,
        env: { ...process.env, DSH_INSTALL_ROOT: h1EmptyRoot },
        timeout: 15000,
        stdio: ['ignore', 'ignore', stderrFd],
      })
    } finally {
      closeSync(stderrFd)
    }
    const stderr = readFileSync(stderrPath, 'utf8')
    const notStarted = negativeChild.error?.code === 'EPERM'
      && typeof negativeChild.error.syscall === 'string' && negativeChild.error.syscall.startsWith('spawnSync ')
      && !(negativeChild.pid > 0) && negativeChild.status === null && negativeChild.signal === null && stderr === ''
    if (notStarted) {
      skipped += 1
      console.log('SKIP  ' + JSON.stringify({ scope: 'H1-NEGATIVE-SPAWN', code: 'EPERM', reason: 'spawnSync EPERM，H1 缺包负例子进程未启动' }))
    } else {
      const negativeChildOk = negativeChild.error === undefined
        && negativeChild.signal === null
        && Number.isInteger(negativeChild.status)
        && negativeChild.status !== 0
        && stderr.includes('[host-deps] 显式安装根内未找到宿主真包 @deepseek-ai/dsh-llm')
      check('H1 显式缺根/缺包失败且不回退 profile/全局' + (negativeChildOk ? '' : '，status=' + String(negativeChild.status) + ' signal=' + String(negativeChild.signal) + ' stderr=' + JSON.stringify(stderr) + ' error=' + String(negativeChild.error)), negativeChildOk)
    }

    h1Stage = 'H1 子进程声明版本正例'
    const positiveChild = spawnSync(process.execPath, ['--input-type=module', '-e', childCode], {
      cwd: REPO_ROOT,
      env: { ...process.env, DSH_INSTALL_ROOT: H1_ROOT },
      stdio: 'inherit',
    })
    check('H1 当前声明版本真包入口可被隔离钩子解析（仅静态/隔离证据）', positiveChild.error === undefined && positiveChild.status === 0)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const stack = error instanceof Error && typeof error.stack === 'string' ? error.stack : ''
    check('H1 生成 hook ESM/序列化回放失败 [' + h1Stage + ']: ' + message, false)
    console.error('H1 失败堆栈 [' + h1Stage + ']: ' + message + '\n' + (stack === '' ? '（无 stack）' : stack))
  } finally {
    rmSync(h1Fixture, { recursive: true, force: true })
    rmSync(h1EmptyRoot, { recursive: true, force: true })
  }
}
console.log('HUMAN  两个声明版本的真实宿主与模型行为待验：本脚本只证明精确双版本门、显式样本根隔离及实际执行的只读版本判定；不证明其他 API、加载矩阵或 GUI/provider 实机通过')

// S3：包级与全局管理行两条 locale 通道经 exports 真实解析。
const LOCALE_CHANNELS = [
  { label: '包卡片', specifier: 'dsh-extra-plan', dir: 'locale', zh: { title: '按需规划模式', description: '按需规划模式的预设、设置与启动核对' }, en: { title: 'Extra Plan', description: 'Preset, settings, and startup check' } },
  { label: '全局管理行', specifier: 'dsh-extra-plan/settings', dir: join('locale', 'settings'), zh: { title: '按需规划模式全局管理', description: '统一管理配置、预设核对与界面加载' }, en: { title: 'Extra Plan Global Manager', description: 'Manage configuration, preset checks, and UI loading' } },
]
const pluginDir = join(REPO_ROOT)
const exportsMap = pluginPkg !== undefined ? asRecord(pluginPkg.exports) : {}
check('S3 exports 保留根包/settings 两条 locale 通道', exportsMap['./settings/locale/*'] === './locale/settings/*' && exportsMap['./locale/*.json'] === './locale/*.json')
const localeProblems = []
for (const channel of LOCALE_CHANNELS) {
  for (const lang of ['zh', 'en']) {
    const expected = channel[lang]
    let parsed
    try { parsed = JSON.parse(readFileSync(join(pluginDir, channel.dir, lang + ".json"), "utf8")) } catch { localeProblems.push(channel.label + "/" + lang + " 读取或解析失败"); continue }
    const keys = parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? Object.keys(parsed) : []
    const meta = asRecord(parsed?.meta)
    if (keys.length !== 1 || keys[0] !== 'meta') localeProblems.push(channel.label + '/' + lang + ' 顶层键应只有 meta')
    if (meta.title !== expected.title) localeProblems.push(channel.label + '/' + lang + ' title 不符')
    if (meta.description !== expected.description) localeProblems.push(channel.label + '/' + lang + ' description 不符')
  }
}
check('S3 两组字典真实文件只有 meta 键且文案精确匹配' + (localeProblems.length > 0 ? '，异常: ' + localeProblems.join('; ') : ''), localeProblems.length === 0)
const resolveProblems = []
for (const channel of LOCALE_CHANNELS) {
  for (const lang of ['zh', 'en']) {
    const target = join(pluginDir, channel.dir, lang + ".json")
    let resolved
    try { resolved = createRequire(join(pluginDir, "package.json")).resolve(channel.specifier + "/locale/" + lang + ".json") } catch { resolveProblems.push(channel.label + "/" + lang + " 不可解析"); continue }
    if (resolved !== target) resolveProblems.push(channel.label + "/" + lang + " 解析到 " + resolved)
  }
}
check('S3 四个当前 locale specifier 经 exports 真实解析命中各自文件' + (resolveProblems.length > 0 ? '，异常: ' + resolveProblems.join('; ') : ''), resolveProblems.length === 0)
check('S4 空 schema 为权威空集合', assemblySource.includes('schemaNames === null || schemaNames.has(tool.name)'))
if (notRun > 0) console.log('NOT-RUN  ' + notRun)
console.log('\n通过 ' + pass + ', 失败 ' + fail + ', 跳过 ' + skipped)
process.exit(fail === 0 ? 0 : 1)
