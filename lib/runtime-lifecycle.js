// per-apply runtime lifecycle：save 注册、probe 认领、计数器与 run_code 拒绝记录。
// 仅 dispatchNotices 可由 options.dispatchNotices 注入进程级共享表；其余状态仍为 per-apply 闭包（未注入时 dispatchNotices 也每次新建）。
import { PROBER_PRESET_ID } from './role-contract.js'
import { toolExecutionOf } from './host/tool-execution.js'

// 闸门工具名：与 lib/extra-plan-gate-tool.js 里定义对象的 name 同值（该常量未导出，此处按值复用），
// 也与 index.js pre-execute 判定的字面量同值。本文件只把它放进相位名字集，不持有工具定义。
const GATE_TOOL_NAME = 'extra_plan_gate'

export function createRuntimeLifecycle(options = {}) {
  const {
    isBootstrapPhase,
    isAnchoredBootstrapPhase,
    isSubagentChild, isPlannerChild, toolSchemasOf, schemasHasWriteTools,
    isRunCodeSubCall, runCodeDispatchCapText,
  } = options

  const probeClaimed = new WeakSet()
  const pendingProbeClaims = new Map()
  const lastSessionAnchors = new Map()
  const pollGuardCounters = new Map()
  const subCallCounters = new Map()
  const toolJobsNoticesConsumed = new Map()
  const dispatchNotices = options.dispatchNotices instanceof Map ? options.dispatchNotices : new Map()
  const runCodeDenyRecords = new Map()

  // 相位名字集（0.3.0）：0.3.0 删除了 register(tool, { when }) 的第二参，相位屏蔽改为「插件根 ctx include 一次 +
  // 按 agent 名字集」，本函数产出该 agent 此刻应见的工具名；仅锚定引导目标在 F 相位隐藏插件工具
  // （为空数组，4 个工具全部不可见）。F 空集判据优先取 options.isAnchoredBootstrapPhase，未提供时回退 isBootstrapPhase。
  // 角色名单的三条判据与 applyToolSubset 的降级注册逐字同源：save_plan/edit_plan_draft 同一条件、save_probe 同一条件、
  // extra_plan_gate 同一条件（只属主会话）。不注册、不写盘、不建订阅；唯一的共享状态交互是 probeClaimFor 的
  // 认领消费——它与原注册点同一处调用、同一语义（首次认领后经 probeClaimed 稳定为真），重复调用结果稳定。
  function toolNamesFor(agent) {
    if (typeof isAnchoredBootstrapPhase === 'function') {
      if (isAnchoredBootstrapPhase(agent)) return []
    } else if (typeof isBootstrapPhase === 'function' && isBootstrapPhase(agent)) return []
    const names = []
    if (isPlannerChild(agent) || !isSubagentChild(agent)) names.push('save_plan', 'edit_plan_draft')
    if (!isSubagentChild(agent) || probeClaimFor(agent)) names.push('save_probe')
    if (!isSubagentChild(agent)) names.push(GATE_TOOL_NAME)
    return names
  }

  // 相位名字集刷新：agent/created、agent/pre-step 与相位释放刷新共用，只改该 agent 的名字集
  // （不产生 per-agent 注册）。失败一律不向钩子抛出：调用方的既有 try/catch 照常走完，钩子不被阻断。
  // extra_plan_gate 也随名字集下发（工具定义在 index.js 构造并注册进 subset），本函数不持有任何工具定义。
  function applyToolSubset(agent, subset) {
    try {
      subset.set(agent, toolNamesFor(agent))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      console.warn('extra-plan: per-agent tool subset refresh failed: ' + message)
    }
  }

  // 精确预设独立于 per-apply 待认领数；只有缺失字符串身份才使用兼容回退。
  function probePresetStateOf(agent) {
    try {
      const preset = agent?.session?.header?.agentPreset
      if (preset === PROBER_PRESET_ID) return 'prober'
      return typeof preset === 'string' && preset !== '' ? 'other' : 'unknown'
    } catch (error) {
      return 'unreadable'
    }
  }

  function probeClaimFor(agent) {
    const presetState = probePresetStateOf(agent)
    if (presetState === 'prober') return true
    if (presetState !== 'unknown') return false
    if (probeClaimed.has(agent)) return true
    if (typeof isSubagentChild !== 'function' || !isSubagentChild(agent)) return false
    if (typeof isPlannerChild === 'function' && isPlannerChild(agent)) return false
    const header = agent.session.header
    const parentSession = header !== undefined && header !== null ? header.parentSession : undefined
    if (typeof parentSession !== 'string') return false
    const pending = pendingProbeClaims.get(parentSession)
    if (pending === undefined || typeof pending !== 'number' || pending <= 0) return false
    const schemas = toolSchemasOf(agent)
    if (schemas === undefined || schemasHasWriteTools(schemas)) return false
    pendingProbeClaims.set(parentSession, pending - 1)
    if (pending - 1 <= 0) pendingProbeClaims.delete(parentSession)
    probeClaimed.add(agent)
    return true
  }

  function recordProbeClaim(sessionId) {
    pendingProbeClaims.set(sessionId, (pendingProbeClaims.get(sessionId) || 0) + 1)
  }

  function noteRunCodeSubCall(sessionId, rid, cap) {
    const bucket = subCallCounters.get(sessionId)
    const passed = rid === '' || bucket === undefined ? 0 : (bucket.get(rid) || 0)
    if (rid === '' || passed >= cap) return runCodeDispatchCapText(rid === '' ? '?' : rid, passed + 1, cap)
    if (bucket === undefined) subCallCounters.set(sessionId, new Map([[rid, passed + 1]]))
    else bucket.set(rid, passed + 1)
    return null
  }

  function recordRunCodeDeny(agent, exec, reason) {
    // 调用标识只认 DTO（入口内归一化一次）。DTO 已把非字符串折成空串，
    // 回落表达式：rootCallId 非空串优先、否则回落 callId（与 dto.rootId 同口径）。
    const dto = toolExecutionOf(exec)
    if (!isRunCodeSubCall(exec)) return
    if (typeof reason !== 'string' || reason === '') return
    const sessionId = agent !== undefined && agent !== null && agent.session !== undefined && agent.session !== null && agent.session.header !== undefined && agent.session.header !== null ? agent.session.header.id : undefined
    if (typeof sessionId !== 'string' || sessionId === '') return
    const rid = dto.rootCallId !== '' ? dto.rootCallId : dto.callId
    let byRoot = runCodeDenyRecords.get(sessionId)
    if (byRoot === undefined) { byRoot = new Map(); runCodeDenyRecords.set(sessionId, byRoot) }
    let reasons = byRoot.get(rid)
    if (reasons === undefined) { reasons = new Set(); byRoot.set(rid, reasons) }
    reasons.add(reason)
  }

  function takeRunCodeDenyRecords(sessionId, rootId) {
    if (typeof sessionId !== 'string' || sessionId === '') return undefined
    const byRoot = runCodeDenyRecords.get(sessionId)
    if (byRoot === undefined) return undefined
    const reasons = byRoot.get(rootId)
    if (reasons === undefined) return undefined
    byRoot.delete(rootId)
    return reasons
  }

  function disposeSession(sessionId) {
    pendingProbeClaims.delete(sessionId)
    runCodeDenyRecords.delete(sessionId)
    lastSessionAnchors.delete(sessionId)
    pollGuardCounters.delete(sessionId)
    toolJobsNoticesConsumed.delete(sessionId)
    subCallCounters.delete(sessionId)
    dispatchNotices.delete(sessionId)
  }

  return {
    probeClaimFor, recordProbeClaim,
    toolNamesFor, applyToolSubset,
    pendingProbeClaims, lastSessionAnchors, pollGuardCounters,
    subCallCounters, toolJobsNoticesConsumed, runCodeDenyRecords, dispatchNotices,
    noteRunCodeSubCall, recordRunCodeDeny, takeRunCodeDenyRecords, disposeSession,
    pendingProbeCount: (sessionId) => pendingProbeClaims.get(sessionId) || 0,
  }
}
