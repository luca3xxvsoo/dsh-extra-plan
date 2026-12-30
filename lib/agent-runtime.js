// 每次 apply 独立创建 agent runtime factory；告警去重状态不跨工厂实例共享。

import { isSubagentChild } from './agent-session.js'
import { ROLE_IDS, PLANNER_PRESET_ID, PROBER_PRESET_ID, REVIEWER_PRESET_ID } from './role-contract.js'
import { scopedPortOf } from './host/port.js'
import { toolSchemas, toolsServiceOf } from './host/tools.js'

const CHILD_HOST_MODE_BY_PRESET = Object.freeze(Object.assign(Object.create(null), {
  [ROLE_IDS[0]]: 'workspace-write',
  [PLANNER_PRESET_ID]: 'read-only',
  [REVIEWER_PRESET_ID]: 'workspace-write',
  [PROBER_PRESET_ID]: 'read-only',
}))

// 规划子代理的会话角色预设 id（与 assets/presets/extra-plan/agent.cordis.yml 第二文档一致）。
export { PLANNER_PRESET_ID } from './role-contract.js'

// 只有 parent session 存在时委派才算 live；缺少 parent/agents 或读取出错都 fail-open。
export function isLiveDelegation(agent, agents) {
  const header = agent.session.header
  if (header === undefined || header === null) return true
  const parentSession = header.parentSession
  if (parentSession === undefined) return true
  if (agents === undefined) return true
  try {
    return agents.get(parentSession) !== undefined
  } catch (error) {
    return true
  }
}

export function createAgentRuntime({ getAgents, sandboxPolicy, warn }) {
  const getAgentsOf = typeof getAgents === 'function' ? getAgents : () => undefined
  const warnOf = typeof warn === 'function' ? warn : (...args) => console.warn(...args)
  const warnedAboutMissingParentAgent = new WeakSet()

  function isChild(agent, events) {
    if (!isSubagentChild(agent, events)) return false
    const liveDelegation = isLiveDelegation(agent, getAgentsOf())
    if (!liveDelegation && !warnedAboutMissingParentAgent.has(agent)) {
      warnedAboutMissingParentAgent.add(agent)
      warnOf('extra-plan: subagent session "' + agent.session.header.id + '" is live without its parent agent — root gates apply (resumed-as-root or misclassification)')
    }
    return liveDelegation
  }

  function isPresetChild(agent, events, presetId) {
    if (agent === undefined || agent === null) return false
    const session = agent.session
    if (session === undefined || session === null) return false
    const header = session.header
    if (header === undefined || header === null) return false
    const preset = typeof header.agentPreset === 'string' ? header.agentPreset : ''
    return preset === presetId && isSubagentChild(agent, events)
  }

  // 规划子代理按原始子身份和精确预设 'extra-plan-planner' 判定；父代理是否驻留只参与 isChild。
  // 宿主 subagent descriptor 的 mode 恒为 continuable（manager 固定值），
  // 不能再作判据；判据改为会话 header 的角色预设 id，其余值与缺失一律非 planner。
  function isPlannerChild(agent, events) {
    return isPresetChild(agent, events, PLANNER_PRESET_ID)
  }

  // 验收者子代理：子会话且 session.header.agentPreset === 'extra-plan-reviewer'。
  function isReviewerChild(agent, events) {
    return isPresetChild(agent, events, REVIEWER_PRESET_ID)
  }

  // 真实工具集防御取数：不缓存，服务缺失/异常/非数组均返回 undefined。
  // 工具面经 lib/host/tools.js 取用（方法名不在此出现）；服务形状闸为「服务须为对象、
  // 作用域 port 须有 get」（普通函数型服务返回 undefined），非数组/抛出由适配器折叠为 undefined。
  function toolSchemasOf(agent) {
    if (agent === undefined || agent === null) return undefined
    // agent 作用域缺失时 scopedPortOf 会抛出，这里折算为 undefined（不读 agent.ctx 别名）。
    let agentPort
    try { agentPort = scopedPortOf(agent) } catch (error) { return undefined }
    if (agentPort === undefined || agentPort === null) return undefined
    if (typeof agentPort.get !== 'function') return undefined
    if (typeof toolsServiceOf(agent) !== 'object') return undefined
    return toolSchemas(agent)
  }

  function applyChildPolicy(agent) {
    const session = agent.session
    const header = session !== undefined && session !== null ? session.header : undefined
    const preset = header !== undefined && header !== null ? header.agentPreset : undefined
    if (typeof preset !== 'string' || !Object.prototype.hasOwnProperty.call(CHILD_HOST_MODE_BY_PRESET, preset)) return
    const mode = CHILD_HOST_MODE_BY_PRESET[preset]
    const override = sandboxPolicy !== undefined && sandboxPolicy !== null && typeof sandboxPolicy.overrideOf === 'function'
      ? sandboxPolicy.overrideOf(session)
      : undefined
    if (override === mode) return
    session.append('sandbox/mode', { mode, source: 'delegation' })
  }


  // 子会话基线：只做角色识别与宿主模式落定。用量账本由插件启动扫描会话日志维护，
  // 这里没有账本折叠调用（子会话用量不在 disposed/创建时折叠落账）。
  function childBaseline(agent, events) {
    const child = isChild(agent, events)
    if (child) applyChildPolicy(agent)
    return child
  }

  return { isChild, isPlannerChild, isReviewerChild, toolSchemasOf, childBaseline }
}
