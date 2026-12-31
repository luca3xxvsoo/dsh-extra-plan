// 目标会话的 AgentPreset 身份读取适配器：宿主会话头形状（agent.session.header.agentPreset 与
// sessionQuery.observeSession 返回的 observation.header.agentPreset）只在本文件读取，是本项目读取
// 「某个目标 Session 属于哪个预设」的唯一入口。
// 判定归调用方：本文件只交出预设名或 null，不做路线判定、不产出闸门文案、不引用词表。
// 读取顺序：先取 SERVICES.agents 的 get(targetId)（驻留目标同步读 agent.session.header.agentPreset）；
// 未驻留时取 SERVICES.sessionQuery 的 observeSession(targetId, { projectionMode: 'none', signal })
// 读 observation.header.agentPreset，lease 在同一 finally 内释放。
// 返回契约：驻留目标同步返回 string|null（同步闸门可直接消费）；未驻留目标的身份只能异步读取，
// 返回 Promise<string|null>，调用方必须 await。服务/方法缺失、观察抛错、目标未驻留且无观察能力
// 一律折叠为 null，绝不向外抛错。
// 导出：targetAgentPresetOf、mcpAgentLineageFactsOf（驻留血缘与当前预设事实）。

import { SERVICES, serviceGet } from './services.js'

// 观察租约只取 header 事实：projectionMode 'none' 不物化事件投影，signal 供调用方取消。
const COLD_PROJECTION_MODE = 'none'

function presetOfHeader(header) {
  if (header === undefined || header === null || typeof header !== 'object') return null
  const preset = header.agentPreset
  return typeof preset === 'string' && preset !== '' ? preset : null
}

function presetOfAgent(agent) {
  try {
    const session = agent.session
    return presetOfHeader(session === undefined || session === null ? undefined : session.header)
  } catch (error) {
    return null
  }
}

// agents 服务或 get 方法缺失时返回 undefined（无法判定驻留），由调用方转冷路径。
function residentAgentOf(host, targetId) {
  const agents = serviceGet(host, SERVICES.agents)
  if (agents === undefined || agents === null || typeof agents.get !== 'function') return undefined
  return agents.get(targetId)
}

// 租约只有 [Symbol.dispose] 一种规范释放方式；老形状的 dispose 方法作为兼容兜底。
function releaseLease(lease) {
  if (lease === undefined || lease === null) return
  try {
    if (typeof lease[Symbol.dispose] === 'function') lease[Symbol.dispose]()
    else if (typeof lease.dispose === 'function') lease.dispose()
  } catch (error) {
    // 释放失败不改变已读到的身份结论，也不向外抛错。
  }
}

async function coldPresetOf(host, targetId, options) {
  let lease
  try {
    const sessionQuery = serviceGet(host, SERVICES.sessionQuery)
    if (sessionQuery === undefined || sessionQuery === null || typeof sessionQuery.observeSession !== 'function') return null
    const signal = options === undefined || options === null ? undefined : options.signal
    lease = await sessionQuery.observeSession(targetId, { projectionMode: COLD_PROJECTION_MODE, signal })
    return lease === undefined || lease === null ? null : presetOfHeader(lease.header)
  } catch (error) {
    return null
  } finally {
    releaseLease(lease)
  }
}

export function targetAgentPresetOf(host, targetId, options) {
  if (typeof targetId !== 'string' || targetId === '') return null
  let resident
  try {
    resident = residentAgentOf(host, targetId)
  } catch (error) {
    return null
  }
  if (resident !== undefined && resident !== null) return presetOfAgent(resident)
  return coldPresetOf(host, targetId, options)
}

// 新派的 MCP 归属只查已提交的驻留链，不借用旧会话冷读。身份判定留给策略层。
function committedPresetOf(agent) {
  try {
    const presets = serviceGet(agent.ctx, SERVICES.agentPresets)
    const selected = presets?.composedPreset?.(agent.ctx)
    if (typeof selected === 'string' && selected !== '') return selected
  } catch {}
  const session = agent.session
  try {
    const events = session.snapshotEvents?.() ?? []
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i]?.type === 'agent-preset/selected') {
        const preset = presetOfHeader(events[i].data)
        if (preset !== null) return preset
      }
    }
  } catch {}
  return presetOfHeader(session.header)
}

export function mcpAgentLineageFactsOf(host, agent) {
  const presets = []
  const seen = new Set()
  let current = agent
  try {
    while (current !== undefined && current !== null) {
      const header = current.session?.header
      if (typeof header?.id !== 'string' || header.id === '' || seen.has(header.id)) break
      seen.add(header.id)
      const preset = committedPresetOf(current)
      if (preset !== null) presets.push(preset)
      const parent = header.parentSession
      if (parent === undefined || parent === null || parent === '') return { presets, complete: true }
      if (typeof parent !== 'string' || seen.has(parent)) break
      current = residentAgentOf(host, parent)
      if (current?.session?.header?.id !== parent) break
    }
  } catch {}
  return { presets, complete: false }
}
