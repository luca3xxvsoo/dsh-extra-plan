import { isSubagentChild } from './agent-session.js'
import { mcpAgentLineageFactsOf } from './host/agent-identity.js'
import { restrictableNamesOf, restrictTools, toolDefinitions } from './host/tools.js'
import { ROLE_IDS } from './role-contract.js'

const extraPlanPresets = new Set(['extra-plan', ...ROLE_IDS])
const resources = new Set(['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource'])
const isMcpTool = (name) => typeof name === 'string' && (name.startsWith('mcp__') || resources.has(name))
const isMcpSection = (name) => typeof name === 'string' && (name.startsWith('mcp:') || name === 'mcp-resource-servers')

function refresh(agent, state) {
  const names = restrictableNamesOf(agent)
  if (names === null) throw new Error('无法查询子代理继承工具')
  const deny = [...names].filter(isMcpTool).sort()
  const key = deny.join('\n')
  if (key !== state.key) {
    // 同步叠上新限制再移除旧限制，避免名称换代期间出现放行。
    const next = deny.length === 0 ? null : restrictTools(agent, { deny })
    if (deny.length !== 0 && typeof next !== 'function') throw new Error('无法安装子代理 MCP 工具限制')
    const previous = state.release
    state.release = next
    state.key = key
    previous?.()
  }
  state.problem = null
}

export function mountSubagentMcpPolicy(port, host) {
  const tracked = new Map()
  let refreshing = false
  let dirty = false
  let stopped = false
  function refreshTracked() {
    if (stopped) return
    if (refreshing) { dirty = true; return }
    refreshing = true
    const failed = new Set()
    try {
      do {
        dirty = false
        for (const [agent, state] of tracked) {
          if (failed.has(agent)) continue
          try { refresh(agent, state) }
          catch (error) {
            state.problem = error instanceof Error ? error.message : String(error)
            failed.add(agent)
          }
        }
      } while (dirty && !stopped)
    } finally { refreshing = false }
  }

  function untrack(agent) {
    const state = tracked.get(agent)
    tracked.delete(agent)
    try { state?.release?.() }
    catch (error) { console.warn('extra-plan: 释放子代理 MCP 工具限制失败', error) }
  }

  const off = [
    port.on('agent/created', ({ agent, source }) => {
      if (source !== 'startup' || tracked.has(agent) || !isSubagentChild(agent)) return
      const { presets } = mcpAgentLineageFactsOf(host, agent)
      if (!presets.some((preset) => extraPlanPresets.has(preset))) return
      tracked.set(agent, { key: '', release: null, problem: null })
      refreshTracked()
    }),
    port.on('tools/change', refreshTracked),
    port.on('agent/disposed', ({ agent }) => untrack(agent)),
    port.on('system-prompt/assemble', async (assembly, context, next) => {
      const result = await next()
      const state = tracked.get(context.agent)
      if (state === undefined) return result
      const definitions = toolDefinitions(context.agent)
      const remains = (items) => items?.some((tool) => isMcpTool(tool?.name)) === true
      if (state.problem !== null || refreshing || definitions === undefined || remains(definitions) || remains(result.tools) || remains(context.toolStep?.declarations)) {
        throw new Error('extra-plan: 子代理 MCP 装配限制未就绪：' + (state.problem ?? '无法确认工具面已隔离'))
      }
      const sections = result.sections.filter((section) => !isMcpSection(section.name))
      return sections.length === result.sections.length ? result : { ...result, sections }
    }),
  ]
  return () => {
    stopped = true
    for (const stop of off) if (typeof stop === 'function') stop()
    for (const agent of tracked.keys()) untrack(agent)
  }
}
