// A/C/M 与 skill catalog 的静态投影 helper：只读输入，不修改 registry/result。
// 装配形状读取（sections/contexts/tools/variables）与宿主 SDK 渲染入口已迁入 lib/host/assembly.js（B6-1）；
// 本模块只消费契约化投影输入与工具面 DTO，宿主嵌套形状与宿主模块解析入口均不在本文件出现。
import { assemblyPresentationInputOf, sdkRenderFunctionOf, toolSchemaSourceOf, withPresentationParts } from './host/assembly.js'

// 兼容既有导出集合与签名：宿主 SDK 渲染入口与工具服务取用函数引用由装配适配器提供。
export { dshToolsEntryPath, loadSdkRendererModule, toolRegistryOf } from './host/assembly.js'

// creativeMode=false 只改变模型可见投影；registry 绑定和 runtime 安全边界保持不变。
// 下方显式宿主列表是静态宿主值回归的比对来源。
export const HOST_CORDIS_TOOLS = Object.freeze([
  'cordis_inspect_list',
  'cordis_inspect_query',
])
export const CORDIS_PRESENTATION_TOOLS = HOST_CORDIS_TOOLS
export const CORDIS_PRESENTATION_TOOL_SET = new Set(CORDIS_PRESENTATION_TOOLS)
// 两个只读 Cordis 名称继续从呈现层隐藏；runtime binding 不变。
export const PTC_SECTION_NAME = 'tools:ptc-only'
export const SDK_SECTION_NAME = 'tools:sdk'
export const READ_SECTION_NAME = 'tool:read'
// C=1 创造模式官方 skill 面（skill-filesystem 行 bundledSkillDir 静态注册，换通道原因：
// 旧 customSkillDirs 经 ctx.fs 扫 asar 抛非 absent 错 → 改 trustedHost/node:fs 通道 + watch: false）：
// 跨版本模型可见投影集合：rc.1旧三名与 rc.2/rc.3 共用的 dsh-doc，不代表任一宿主的物理技能数；C=0 时由 projectSkillCatalogDecision 从模型可见 catalog 隐藏
// （旧实现是「不在插件里注册」；静态注册后改为投影隐藏——仅名字不可见，按名调用仍可达）。
export const CREATIVE_SKILL_NAMES = new Set([
  // DSH_COMPAT_RC1：旧 rc.1 兼容三名；删除边界仅限这三名且须另行授权，不含共享安全核心。
  'cordis-plugin-development',
  'editing-cordis-compositions',
  'cordis-composition-reference',
  // DSH_CURRENT_RC2：最新路径的 dsh-doc（rc.2 与 rc.3 共用），不在 rc.1 删除边界内；agent-experience 不加入此集合。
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
// 回填经 withPresentationParts，产出与迁移前 {...assembly, sections, tools} 逐字节一致（非数组原值原样保留）。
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

export function sdkSchemasForRendering(schemas) {
  return filteredCordisSchemas(schemas)
    .filter((schema) => schema.name !== 'run_code')
    .map((schema) => ({
      ...schema,
      output: schema.output !== undefined ? schema.output : { type: 'object', additionalProperties: true },
    }))
}

// 返回当前语言对应的官方 renderer 函数引用；解析路径与按锚点隔离的模块缓存由 lib/host/assembly.js 持有。
export async function resolveToolsSdkRenderer(language = 'typescript', installAnchor) {
  return sdkRenderFunctionOf(language, installAnchor)
}

// 只接收已过滤 schema，整体调用官方 renderer 重建 tools:sdk，不从原始文本删块。
export async function renderFilteredToolsSdk(schemas, language = 'typescript', installAnchor) {
  const render = await resolveToolsSdkRenderer(language, installAnchor)
  return render(sdkSchemasForRendering(schemas))
}

export function toolSdkSchemasOf(agent) {
  const source = toolSchemaSourceOf(agent)
  if (source === undefined) return undefined
  try {
    // 0.2.2 取数口：definitions(agent)（agent 是合法 ScopeKey）由装配适配器取好。parameters 原样透传不 snapshot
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
