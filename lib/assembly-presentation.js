// A/C/M 与 skill catalog 的静态投影 helper：只读输入，不修改 registry/result。
// 装配形状读取（sections/contexts/tools/variables）与宿主 SDK 渲染入口已迁入 lib/host/assembly.js；
// 本模块只消费契约化投影输入与工具面 DTO，宿主嵌套形状与宿主 SDK 渲染入口解析不在本文件出现；
// 唯一的宿主模块读取是按 installAnchor 动态解析 @deepseek-ai/dsh-sandbox 的 canonical escalation 字段常量。
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import { assemblyPresentationInputOf, sdkRenderFunctionOf, toolSchemaSourceOf, withPresentationParts } from './host/assembly.js'

// 兼容既有导出集合与签名：宿主 SDK 渲染入口与工具服务取用函数引用由装配适配器提供。
export { dshToolsEntryPath, loadSdkRendererModule, toolRegistryOf } from './host/assembly.js'

// creativeMode=false 只改变模型可见投影；registry 绑定和 runtime 安全边界保持不变。
// 下方显式宿主列表是静态宿主值回归的比对来源。
export const HOST_CORDIS_TOOLS = Object.freeze([
  'cordis_inspect',
])
export const CORDIS_PRESENTATION_TOOLS = HOST_CORDIS_TOOLS
export const CORDIS_PRESENTATION_TOOL_SET = new Set(CORDIS_PRESENTATION_TOOLS)
// 该只读 Cordis 名称继续从呈现层隐藏；runtime binding 不变。
export const PTC_SECTION_NAME = 'tools:ptc-only'
export const SDK_SECTION_NAME = 'tools:sdk'
export const READ_SECTION_NAME = 'tool:read'
// C=1 创造模式官方 skill 面（skill-filesystem 行 bundledSkillDir 静态注册，换通道原因：
// 旧 customSkillDirs 经 ctx.fs 扫 asar 抛非 absent 错 → 改 trustedHost/node:fs 通道 + watch: false）：
// 模型可见投影集合只有 dsh-doc，不代表宿主的物理技能数；C=0 时由 projectSkillCatalogDecision 从模型可见 catalog 隐藏
// （旧实现是「不在插件里注册」；静态注册后改为投影隐藏——仅名字不可见，按名调用仍可达）。
export const CREATIVE_SKILL_NAMES = new Set([
  // 创造名只有 dsh-doc；agent-experience 不加入此集合。
  'dsh-doc',
])

export function sectionOf(sections, name) {
  if (!Array.isArray(sections)) return undefined
  return sections.find((section) => section !== null && typeof section === 'object' && section.name === name)
}

// HP 首轮的 tool:read 文本由 index.js 的 cfg.bootstrapReadHint 提供，本模块不渲染该最小提示。

export function skillCatalogEntriesOf(source) {
  if (source === null || typeof source !== 'object' || source.kind !== 'skill-catalog' || !Array.isArray(source.entries)) return undefined
  const entries = []
  for (const entry of source.entries) {
    if (entry === null || typeof entry !== 'object' || typeof entry.name !== 'string' || typeof entry.description !== 'string') return undefined
    entries.push({ name: entry.name, description: entry.description })
  }
  return entries
}

export function renderSkillCatalogText(source, entries) {
  const lines = ['<system-reminder>']
  if (source.update === true) {
    lines.push('The available skill catalog changed. This complete catalog replaces every earlier available-skills list in this session:', '', '<available_skills>')
    for (const entry of entries) lines.push('- \`' + entry.name + '\`: ' + entry.description)
    lines.push('</available_skills>', '')
    if (entries.length === 0) {
      lines.push('No skills are currently available through the \`skill\` tool. Do not use names from earlier skill catalogs.')
      lines.push('A user may still invoke a skill directly; its <skill_content> block then appears in this conversation. Follow it, and do not call the \`skill\` tool for it.')
    } else {
      lines.push('Use only names in this replacement catalog. If the user names a listed skill, or the task clearly matches its description, call the \`skill\` tool with the exact name before acting.')
      lines.push('A user may also invoke a skill directly; its <skill_content> block then appears in this conversation. Follow it, and do not call the \`skill\` tool again for that skill.')
    }
  } else {
    lines.push('A skill is a reusable set of task-specific instructions. The following skills are available in this session:', '', '<available_skills>')
    for (const entry of entries) lines.push('- \`' + entry.name + '\`: ' + entry.description)
    lines.push('</available_skills>', '')
    lines.push('If the user names a skill, or the task clearly matches its description, call the \`skill\` tool with the exact skill name before taking task actions. This catalog contains summaries only; do not infer or follow the skill instructions until it has been loaded.')
    lines.push('A user may also invoke a skill directly; its <skill_content> block then appears in this conversation. Follow it, and do not call the \`skill\` tool again for that skill.')
  }
  lines.push('</system-reminder>')
  return lines.join('\n')
}

export function projectSkillCatalogDecision(decision) {
  if (decision === null || typeof decision !== 'object' || decision.kind === 'reject' || !Array.isArray(decision.messages)) return decision
  let changed = false
  const messages = decision.messages.map((message) => {
    if (message === null || typeof message !== 'object') return message
    const entries = skillCatalogEntriesOf(message.source)
    if (entries === undefined) return message
    const visible = entries.filter((entry) => !CREATIVE_SKILL_NAMES.has(entry.name))
    if (visible.length === entries.length) return message
    changed = true
    const source = { ...message.source, entries: visible }
    const text = renderSkillCatalogText(source, visible)
    let replaced = false
    const content = Array.isArray(message.content)
      ? message.content.map((part) => {
        if (!replaced && part !== null && typeof part === 'object' && part.type === 'text') {
          replaced = true
          return { ...part, text }
        }
        return part
      })
      : []
    if (!replaced) content.push({ type: 'text', text })
    return { ...message, source, content }
  })
  return changed ? { ...decision, messages } : decision
}

export function isCordisPresentationTool(name) {
  return typeof name === 'string' && CORDIS_PRESENTATION_TOOL_SET.has(name)
}

export function filteredCordisSchemas(schemas) {
  if (!Array.isArray(schemas)) return []
  return schemas.filter((schema) => schema !== null && typeof schema === 'object' && !isCordisPresentationTool(schema.name))
}

export function hasSection(sections, name) {
  return Array.isArray(sections) && sections.some((section) => section !== null && typeof section === 'object' && section.name === name)
}

export function hasNonEmptySection(sections, name) {
  return Array.isArray(sections) && sections.some((section) => section !== null && typeof section === 'object' && section.name === name && typeof section.text === 'string' && section.text !== '')
}

// 只投影 PromptAssembly 的模型可见副本；不修改 registry、result 或其 schema。
// 宿主嵌套形状只经装配适配器的契约化输入读取（sections/tools/contexts/variables），本函数只做投影判定；
// 回填经 withPresentationParts，产出 {...assembly, sections, tools}（非数组原值原样保留）。
export function projectAssemblyForPresentation(assembly, schemas, options = {}) {
  const input = assemblyPresentationInputOf(assembly)
  if (input === null) return assembly
  const hideCordis = options.hideCordis !== false
  const ptcOnly = options.ptcOnly === true
  const keepSectionNames = options.keepSectionNames instanceof Set ? options.keepSectionNames : null
  const schemaNames = Array.isArray(schemas)
    ? new Set(schemas.filter((schema) => schema !== null && typeof schema === 'object' && typeof schema.name === 'string').map((schema) => schema.name))
    : null
  const tools = input.tools === null
    ? null
    : input.tools.filter((tool) => {
      if (tool === null || typeof tool !== 'object' || typeof tool.name !== 'string') return false
      if (hideCordis && isCordisPresentationTool(tool.name)) return false
      if (ptcOnly && tool.name !== 'run_code') return false
      return schemaNames === null || schemaNames.has(tool.name)
    })
  const sections = input.sections === null
    ? null
    : input.sections
      .filter((section) => section !== null && typeof section === 'object' && section.name !== 'tool:cordis' && (keepSectionNames === null || keepSectionNames.has(section.name)))
      .map((section) => section.name === SDK_SECTION_NAME && typeof options.sdkText === 'string'
        ? { ...section, text: options.sdkText }
        : section)
  return withPresentationParts(assembly, { sections, tools })
}

// PTC confine 投影（与 0.4 宿主 omitSandboxParameters/projectBindingSchema 同口径）：
// runtime.sandboxMode !== undefined 时，内层工具声明不再广告可由外层 run_code 统一升级的
// sandbox_permissions/justification；canonical 字段形状的唯一真源是 @deepseek-ai/dsh-sandbox 的
// ESCALATION_SCHEMA_FIELDS，按 installAnchor 动态解析，不在本文件硬编码常量值。
const escalationFieldsByAnchor = new Map()

function escalationSchemaFieldsOf(installAnchor) {
  if (typeof installAnchor !== 'string' || installAnchor.trim() === '') return undefined
  if (escalationFieldsByAnchor.has(installAnchor)) return escalationFieldsByAnchor.get(installAnchor)
  let fields
  try {
    const sandboxModule = createRequire(installAnchor)('@deepseek-ai/dsh-sandbox')
    const candidate = sandboxModule?.ESCALATION_SCHEMA_FIELDS
    if (candidate !== null && typeof candidate === 'object' && Object.keys(candidate).length > 0) fields = candidate
  } catch (error) {
    fields = undefined
  }
  escalationFieldsByAnchor.set(installAnchor, fields)
  return fields
}

function omitCanonicalSandboxParameters(parameters, escalationFields) {
  if (parameters === null || typeof parameters !== 'object' || Array.isArray(parameters)) return parameters
  const properties = parameters.properties
  if (parameters.type !== 'object' || properties === null || typeof properties !== 'object' || Array.isArray(properties)) return parameters
  const matches = Object.values(escalationFields).some((expected) =>
    isDeepStrictEqual(properties.sandbox_permissions, expected.sandbox_permissions)
    && isDeepStrictEqual(properties.justification, expected.justification))
  if (!matches) return parameters
  const nextProperties = { ...properties }
  delete nextProperties.sandbox_permissions
  delete nextProperties.justification
  const nextRequired = Array.isArray(parameters.required)
    ? parameters.required.filter((name) => name !== 'sandbox_permissions' && name !== 'justification')
    : undefined
  const next = { ...parameters, properties: nextProperties }
  if (nextRequired !== undefined && nextRequired.length > 0) next.required = nextRequired
  else delete next.required
  return next
}

// runtime 取不到（undefined/null）时不做任何 confine 投影；只有 runtime.sandboxMode 已定义才删字段。
// installAnchor 指向 dsh 应用 package.json，用于动态解析 canonical escalation 字段常量。
export function sdkSchemasForRendering(schemas, runtime, installAnchor) {
  const rendered = filteredCordisSchemas(schemas)
    .filter((schema) => schema.name !== 'run_code')
    .map((schema) => ({
      ...schema,
      output: schema.output !== undefined ? schema.output : { type: 'object', additionalProperties: true },
    }))
  if (runtime === undefined || runtime === null || runtime.sandboxMode === undefined) return rendered
  const escalationFields = escalationSchemaFieldsOf(installAnchor)
  // 常量无法从 anchor 解析时不假设 schema 形状、不删任何字段。
  if (escalationFields === undefined) return rendered
  return rendered.map((schema) => {
    const parameters = omitCanonicalSandboxParameters(schema.parameters, escalationFields)
    return parameters === schema.parameters ? schema : { ...schema, parameters }
  })
}

// 按 (官方 renderer 引用, programFormat) 记忆化的渲染函数：同一对输入始终返回同一函数引用，
// 供 sdkTextCache 以 renderer 身份作缓存键；不在每次渲染时新建闭包。
const renderersByProgramFormat = new WeakMap()

function programFormatOf(value) {
  if (typeof value === 'string' && value !== '') return value
  if (value !== null && typeof value === 'object' && typeof value.programFormat === 'string' && value.programFormat !== '') return value.programFormat
  return 'function-body'
}

function rendererForProgramFormat(renderer, programFormat) {
  let byFormat = renderersByProgramFormat.get(renderer)
  if (byFormat === undefined) {
    byFormat = new Map()
    renderersByProgramFormat.set(renderer, byFormat)
  }
  let formatted = byFormat.get(programFormat)
  if (formatted === undefined) {
    formatted = (schemas) => renderer(schemas, programFormat)
    byFormat.set(programFormat, formatted)
  }
  return formatted
}

// 返回当前语言对应、已绑定 programFormat 的官方渲染函数；解析路径与按锚点隔离的模块缓存由 lib/host/assembly.js 持有。
// programFormat 缺省 'function-body'；也可直接传 runtime（取其 programFormat）；0.4 Node runtime 为 'scoped-repl'。
export async function resolveToolsSdkRenderer(language = 'typescript', installAnchor, programFormat = 'function-body') {
  const renderer = await sdkRenderFunctionOf(language, installAnchor)
  return rendererForProgramFormat(renderer, programFormatOf(programFormat))
}

// 只接收已过滤 schema，整体调用官方 renderer 重建 tools:sdk，不从原始文本删块。
// runtime 可传 0.4 ptcRuntime 对象（读取 runtime.programFormat 与 runtime.sandboxMode）；不传则按
// function-body、不投影，保持旧调用可用。
export async function renderFilteredToolsSdk(schemas, language = 'typescript', installAnchor, runtime) {
  const runtimeObject = runtime !== null && typeof runtime === 'object' ? runtime : undefined
  const render = await resolveToolsSdkRenderer(language, installAnchor, programFormatOf(runtimeObject ?? runtime))
  return render(sdkSchemasForRendering(schemas, runtimeObject, installAnchor))
}

export function toolSdkSchemasOf(agent) {
  const source = toolSchemaSourceOf(agent)
  if (source === undefined) return undefined
  try {
    // 取数面：宿主 registrations.getAll(scope) 产出的定义列表（经装配适配器 toolSchemaSourceOf 取好）。parameters 原样透传不 snapshot
    // （等于宿主 projectToolSchema(def, false) 口径）；deferLoading 仅 true 时携带；
    // output 取 definition.output?.schema，缺省回退宽松对象 schema。
    if (source.source === 'definitions') {
      return source.items
        .filter((definition) => definition !== null
          && typeof definition === 'object'
          && definition.name !== 'run_code'
          && !isCordisPresentationTool(definition.name))
        .map((definition) => ({
          name: definition.name,
          description: definition.description,
          parameters: definition.parameters,
          ...(definition.deferLoading === true ? { deferLoading: true } : {}),
          output: definition.output?.schema ?? { type: 'object', additionalProperties: true },
        }))
    }
    return source.items.filter((schema) => schema !== null && typeof schema === 'object' && schema.name !== 'run_code' && !isCordisPresentationTool(schema.name)).map((schema) => ({
      ...schema,
      output: schema.output !== undefined ? schema.output : { type: 'object', additionalProperties: true },
    }))
  } catch (error) {
    return undefined
  }
}
