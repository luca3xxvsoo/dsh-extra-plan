// per-apply runtime lifecycle：save 注册、probe 认领、计数器与 run_code 拒绝记录。
import { PROBER_PRESET_ID } from './role-contract.js'
import { TOOLS_METHODS, hasToolsMethod, registerTool as registerToolVia } from './host/tools.js'
import { toolExecutionOf } from './host/tool-execution.js'

export function createRuntimeLifecycle(options = {}) {
  const {
    defineSavePlan, defineSaveProbe, defineEditPlanDraft,
    isBootstrapPhase,
    isSubagentChild, isPlannerChild, toolSchemasOf, schemasHasWriteTools,
    isRunCodeSubCall, runCodeDispatchCapText,
  } = options

  // B4：注册经 lib/host/tools.js 取用（方法名不在此出现）。是否注册、注册顺序、when 相位、
  // 重名与永久/可重试错误分类全部留在本函数；适配器只做事实取用与把 register 抛出折叠成 { ok, reason, error }。
  function registerTool(registered, toolName, defineFn, agent, when) {
    if (registered.has(agent)) return
    if (!hasToolsMethod(agent, TOOLS_METHODS.register)) {
      console.warn('extra-plan: tools service unavailable — ' + toolName + ' not registered')
      return
    }
    let outcome
    try {
      outcome = registerToolVia(agent, defineFn(), typeof when === 'function' ? { when } : undefined)
    } catch (error) {
      // defineFn() 自身抛出：迁移前它和 register 抛出同处一个 try、走同一套分类，这里折叠进同一分类入口。
      outcome = { ok: false, reason: 'threw', value: undefined, error }
    }
    if (outcome.ok) {
      registered.add(agent)
      return
    }
    if (outcome.reason !== 'threw') {
      // 探测与调用之间服务消失：沿用「服务不可用」原文案与不登记语义（迁移前同一分支）。
      console.warn('extra-plan: tools service unavailable — ' + toolName + ' not registered')
      return
    }
    // 错误分类判据与文案逐字沿用迁移前：instanceof Error / error.name / message.includes(...)。
    const error = outcome.error
    const message = error instanceof Error ? error.message : String(error)
    if (error instanceof Error && message.includes('already registered')) {
      registered.add(agent)
      console.warn('extra-plan: ' + toolName + ' already registered in this scope — keeping the existing tool, no retry')
      return
    }
    if (error instanceof Error && (error.name === 'JsonSchemaError' || error.name === 'TypeError' || message.includes('is reserved'))) {
      registered.add(agent)
      console.error('extra-plan: ' + toolName + ' registration failed permanently: ' + message)
      return
    }
    console.error('extra-plan: ' + toolName + ' registration failed: ' + message)
  }

  const savePlanRegistered = new WeakSet()
  const saveProbeRegistered = new WeakSet()
  const probeClaimed = new WeakSet()
  const pendingProbeClaims = new Map()
  const lastSessionAnchors = new Map()
  const pollGuardCounters = new Map()
  const subCallCounters = new Map()
  const toolJobsNoticesConsumed = new Map()
  const runCodeDenyRecords = new Map()

  function saveBootstrapWhen(context) {
    try {
      const agent = context !== null && typeof context === 'object' ? context.agent : undefined
      if (agent === undefined) return true
      return !(typeof isBootstrapPhase === 'function' && isBootstrapPhase(agent))
    } catch (error) {
      return true
    }
  }

  function registerSavePlan(agent) { registerTool(savePlanRegistered, 'save_plan', defineSavePlan, agent, saveBootstrapWhen) }
  function registerSaveProbe(agent) { registerTool(saveProbeRegistered, 'save_probe', defineSaveProbe, agent, saveBootstrapWhen) }
  // edit_plan_draft 与 save_plan/save_probe 同构注册：第 5 参复用同一个 saveBootstrapWhen 引用（不复制 when 函数），
  // 弱集独立（editPlanDraftRegistered），不与 savePlanRegistered 共用。
  const editPlanDraftRegistered = new WeakSet()
  function registerEditPlanDraft(agent) { registerTool(editPlanDraftRegistered, 'edit_plan_draft', defineEditPlanDraft, agent, saveBootstrapWhen) }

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
    // B8-5：调用标识只认 DTO（入口内归一化一次）。DTO 已把非字符串折成空串，
    // 回落表达式与迁移前逐字同构：rootCallId 非空串优先、否则回落 callId（与 dto.rootId 同口径）。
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
  }

  return {
    registerSavePlan, registerSaveProbe, registerEditPlanDraft, probeClaimFor, recordProbeClaim,
    saveBootstrapWhen,
    pendingProbeClaims, lastSessionAnchors, pollGuardCounters,
    subCallCounters, toolJobsNoticesConsumed, runCodeDenyRecords,
    noteRunCodeSubCall, recordRunCodeDeny, takeRunCodeDenyRecords, disposeSession,
    pendingProbeCount: (sessionId) => pendingProbeClaims.get(sessionId) || 0,
  }
}
