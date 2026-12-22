// plugins 根入口的纯决策与 run_code 聚合；无反向 index.js 依赖。
import { sessionEvents } from './agent-session.js'
import { budgetExceeded, budgetExhaustedReason, toolCallsSinceUser, DEFAULT_EXPLORE_BUDGET } from './planner-budget.js'
import { runCodeTextOf, createRunCodeStatic } from './run-code-static.js'
import { pwshMutationEvidence, bashMutationEvidence } from './shell-mutation.js'
import { EXECUTOR_PRESET_ID } from './role-contract.js'
import { EVENT, SPEAKER, EVENT_KINDS } from './host/contract.js'
import { toSessionEventDto, toSessionEventDtos } from './host/session-events.js'
import { toolExecutionOf, ARGS_STATE } from './host/tool-execution.js'

// ── 会话事件入参归一化：供本文件状态回放与引导期判定使用（不再共享给状态通知）─────────────
// 消费者只消费 contract 事件 DTO；不持有宿主事件标识、不接触宿主对象、不写盘。
// 宿主事件形状知识唯一来源 = lib/host/session-events.js；本段只做两形态入参归一、序列判别与按引用缓存。
// 入参两种形态都接受：
//   ① 原始宿主事件数组 → 经适配器归一化一次，结果按「原始数组引用」进 WeakMap 缓存，
//      同一次钩子内多处判定共用同一份 DTO 序列（以数组引用为键，不跨数组误用）；
//   ② 已归一化 DTO 序列 → 按契约基础键识别后原样返回，绝不二次归一化
//      （二次归一化的后果是每行都压成 unknown、类型语义全失）。
// 非数组入参（含 null / undefined）一律给空序列，且不写缓存。
const SESSION_EVENT_KINDS = new Set(EVENT_KINDS)
const sessionEventDtoCache = new WeakMap()

// DTO 序列判别：数组非空、逐元素为普通对象，且同时具备契约基础键——kind 是已知事件类型
// （EVENT_KINDS 之一）、index 是非负整数（适配器写入的原始行下标）。原始宿主行用 type/data 承载事件形状、
// 不具备该键组合，故不会被误判成 DTO 序列。
function isSessionEventDtoSequence(events) {
  if (events.length === 0) return false
  for (const item of events) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return false
    if (typeof item.kind !== 'string' || !SESSION_EVENT_KINDS.has(item.kind)) return false
    if (!Number.isInteger(item.index) || item.index < 0) return false
  }
  return true
}

// 原始事件数组 → DTO 序列（同一数组引用只归一化一次）；DTO 序列原样返回；非数组给空序列。
function eventDtosOf(events) {
  if (!Array.isArray(events)) return []
  if (isSessionEventDtoSequence(events)) return events
  const cached = sessionEventDtoCache.get(events)
  if (cached !== undefined) return cached
  const dtos = toSessionEventDtos(events)
  sessionEventDtoCache.set(events, dtos)
  return dtos
}

const ASK_TOOL = 'ask_user_question'
const GATE_TOOL = 'extra_plan_gate'

// deny 提示模板（与闸门验词同源：引用本次 apply 的 gateRuntime，改词表则提示自动跟随）
function routeDenyReason(toolLabel, state, gateRuntime) {
  if (state && state.route === 'plan') {
    return `规划态下主会话不可写文件：${toolLabel}。探查请走 save_probe，写文件请等方案就绪后走执行者委派`
  }
  if (state && state.route === 'executor') {
    return `执行者态下主会话不直做写入：${toolLabel}。路线已确认「${gateRuntime.words.routeExecutor}」，请通过 subagent 委派执行者执行`
  }
  return `路由未确认：${toolLabel}。只读探查可随时进行。创建/修改/删除文件${gateRuntime.confirm.route}，用户选定路线后才可动手`
}
function planDenyReason(action, state, gateRuntime) {
  if (state && state.route === 'main') {
    return `直行态下不可规划：${action}。「${gateRuntime.words.routeMain}」已选，请直接使用 write/edit/pwsh/bash 等工具动手完成任务`
  }
  if (state && state.route === 'plan' && state.purpose !== 'refine' && state.purpose !== 'redo') {
    return `规划目的尚未确认：${action}。${gateRuntime.confirm.purpose}，答复后再调用 ${action}`
  }
  if (state && state.route === 'plan' && state.clarified === false) {
    return `澄清问答尚未完成：${action}。请先调用 extra_plan_gate 并传入 gate = clarify 做澄清问答（1-3 个关键问题，给候选选项），完成后再调用 ${action}`
  }
  return `子代理未放行：${action}。${gateRuntime.confirm.route}，意图澄清问答后再调用 ${action}`
}
function executorDenyReason(action, state, gateRuntime) {
  return `执行类委派未放行：${action}。请先调用 extra_plan_gate 并传入 gate = route，让用户选择「${gateRuntime.words.routeExecutor}」后再委派执行者`
}

// 当前宿主事件只有 PTC dispatch 形状。

// shell mutation 辅助函数由 lib/shell-mutation.js 提供；下方 import 保持公开 decisions 绑定。



// ── 纯判定函数（模块顶层；经 decisions 导出供场景测试直接复用，防复制漂移） ──

// 会话事件快照的唯一来源 = lib/agent-session.js；本模块不复制子代理识别逻辑。

// 委派角色判定由下方从 lib/agent-runtime.js 导入。
// anchored 引导阶段判定：会话尚未落盘任何工具调用事件。
function filterBootstrapContextDecision(decision, gated) {
  if (gated !== true || decision === null || typeof decision !== 'object' || decision.kind !== 'enter' || !Array.isArray(decision.messages)) return decision
  const messages = decision.messages.filter((message) => {
    if (message === null || typeof message !== 'object' || message.source === null || typeof message.source !== 'object') return true
    return message.source.kind !== 'agent-instructions' && message.source.kind !== 'skill-catalog'
  })
  return messages.length === decision.messages.length ? decision : { ...decision, messages }
}

function projectedSkillCatalogSignature(message) {
  if (message === null || typeof message !== 'object' || message.source === null || typeof message.source !== 'object' || message.source.kind !== 'skill-catalog' || !Array.isArray(message.source.entries)) return undefined
  const entries = []
  for (const entry of message.source.entries) {
    if (entry === null || typeof entry !== 'object' || typeof entry.name !== 'string' || entry.name === '' || typeof entry.description !== 'string') return undefined
    entries.push([entry.name, entry.description])
  }
  return JSON.stringify(entries)
}

function jsonShapeSignature(value, active = new Set()) {
  if (value === null) return 'null'
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : undefined
  if (typeof value !== 'object') return undefined
  if (active.has(value)) return undefined
  active.add(value)
  try {
    if (Array.isArray(value)) {
      const items = []
      for (const item of value) {
        const signature = jsonShapeSignature(item, active)
        if (signature === undefined) return undefined
        items.push(signature)
      }
      return '[' + items.join(',') + ']'
    }
    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) return undefined
    const parts = []
    for (const key of Object.keys(value).sort()) {
      const signature = jsonShapeSignature(value[key], active)
      if (signature === undefined) return undefined
      parts.push(JSON.stringify(key) + ':' + signature)
    }
    return '{' + parts.join(',') + '}'
  } catch {
    return undefined
  } finally {
    active.delete(value)
  }
}

function projectedAgentInstructionsSignature(message) {
  if (message === null || typeof message !== 'object' || message.source === null || typeof message.source !== 'object' || message.source.kind !== 'agent-instructions') return undefined
  if (!Array.isArray(message.content) || message.content.length === 0) return undefined
  return jsonShapeSignature(message.content)
}

function projectedContextSignature(message) {
  if (message === null || typeof message !== 'object' || message.source === null || typeof message.source !== 'object') return undefined
  const kind = message.source.kind
  const signature = kind === 'agent-instructions'
    ? projectedAgentInstructionsSignature(message)
    : kind === 'skill-catalog' ? projectedSkillCatalogSignature(message) : undefined
  return signature === undefined ? undefined : { kind, signature }
}

function dedupeProjectedContextDecision(decision, visibleMessages) {
  if (decision === null || typeof decision !== 'object' || decision.kind !== 'enter' || !Array.isArray(decision.messages)) return decision
  const baselines = new Map()
  if (Array.isArray(visibleMessages)) {
    for (const message of visibleMessages) {
      const projected = projectedContextSignature(message)
      if (projected !== undefined) baselines.set(projected.kind, projected.signature)
    }
  }
  let changed = false
  const messages = []
  for (const message of decision.messages) {
    const projected = projectedContextSignature(message)
    if (projected !== undefined && baselines.get(projected.kind) === projected.signature) {
      changed = true
      continue
    }
    messages.push(message)
    if (projected !== undefined) baselines.set(projected.kind, projected.signature)
  }
  return changed ? { ...decision, messages } : decision
}
// 数组型事件标识（外层 type 写成字符串数组）：适配器按契约不猜语义、把这种行统一落成 unknown 并保留原始下标；
// 闸门只问「这一行是否含指定类别」，于是把数组成员逐个交回适配器分类——本函数不持有宿主标识常量。
function typeArrayMentions(rawEvent, kind) {
  if (rawEvent === null || typeof rawEvent !== 'object' || !Array.isArray(rawEvent.type)) return false
  for (const candidate of rawEvent.type) {
    if (typeof candidate !== 'string') continue
    if (toSessionEventDto({ type: candidate, data: rawEvent.data }, 0).kind === kind) return true
  }
  return false
}

// 首轮相位判定：会话尚未落盘任何工具调用事件即「引导期」。
// 签名带 events：异步钩子必须传自己已预取的 lease.events
// （observeSession 的不可变快照），走 events 通道；
// events 未传或非法（既有夹具、仍走同步快照的调用方）才在 sessionEvents 内部回落到同步快照兜底。
// 只判 DTO 类型；数组型事件标识仍按「含工具调用即非引导期」处理。
function isBootstrapPhase(agent, events) {
  if (agent === undefined || agent === null) return false
  const session = agent.session
  if (session === undefined || session === null) return false
  const raw = sessionEvents(session, events)
  const dtos = eventDtosOf(raw)
  for (let at = 0; at < dtos.length; at += 1) {
    const dto = dtos[at]
    if (dto !== null && typeof dto === 'object' && dto.kind === EVENT.TOOL_CALL) return false
    if (typeArrayMentions(raw[at], EVENT.TOOL_CALL)) return false
  }
  return true
}

// shell 命令解码与 mutation 匹配由 lib/shell-mutation.js 提供。


// 免计瀑布预算的工具白名单（planner 预算计数与 pre-execute 闸门豁免共用）。
const FREE_TOOLS = new Set(['save_plan', 'edit_plan_draft'])

function resetStageState(state) {
  state.purpose = 'none'
  state.clarified = false
}

function resetRouteState(state) {
  state.route = 'none'
  resetStageState(state)
}

function applyGateOutcome(state, gate, result) {
  // outcome 口径：answered 推进状态；cancelled 清空闸门状态（route/purpose/clarified 全复位）；
  // skipped（未作答）与 channel-error（提问通道故障）不改动既有字段。
  // clarify 仅当 route=plan 且 purpose∈{refine,redo} 时由 answered 置位（与 purpose 分支的 route 前置同口径）。
  if (result === null || typeof result !== 'object') return
  const outcome = result.outcome
  if (outcome === 'cancelled') {
    resetRouteState(state)
    return
  }
  if (outcome !== 'answered') return
  if (gate === 'route') {
    // route 覆盖式写入；每次 route 闸门作答都无条件清空 purpose 与 clarified。
    const route = result.route
    if (route !== 'main' && route !== 'executor' && route !== 'plan' && route !== 'none') return
    resetStageState(state)
    state.route = route
    return
  }
  if (gate === 'purpose') {
    // purpose 只在规划路线上成立，写入的同时把澄清态复位。
    if (state.route !== 'plan') return
    const purpose = result.purpose
    if (purpose !== 'refine' && purpose !== 'redo') return
    state.purpose = purpose
    state.clarified = false
    return
  }
  if (gate === 'clarify' && state.route === 'plan' && (state.purpose === 'refine' || state.purpose === 'redo')) state.clarified = true
}

// 三锚点状态机（纯函数，自最近一条人类消息起的事件推导）：
//   route: 'none' | 'main' | 'executor' | 'plan'（用户选「暂不推进」→ 回 'none'，保持未确认）
//   purpose: 'none' | 'refine' | 'redo'（purposeRefine → refine / purposeRedo → redo）
//   clarified: 是否有完成的澄清问答（clarify 闸门 answered 且 route=plan 且 purpose∈{refine,redo} 时置 true，换路线时随阶段态一起清空）
// 唯一推进源是 extra_plan_gate 的调用事件与结果事件（含 run_code 内嵌套的子调用两形态）：
// 调用参数取 gate，结果文本解析 JSON 后取 outcome 与 route/purpose，交 applyGateOutcome 处理：
// answered 按 gate 推进（clarify 仅当 route=plan 且 purpose∈{refine,redo} 时置位 clarified）；cancelled 清空闸门状态（route/purpose/clarified 全复位）；
// skipped（未作答）与 channel-error（提问通道故障）均不改动既有字段。
// 普通 ask_user_question 不再参与状态推导。
// 入参先经 eventDtosOf 归一化为 contract 事件 DTO（原始数组 / DTO 序列两形态均可），
// 判定只认 DTO 类型与 DTO 字段：直呼用 callRef、嵌套子调用用 subCallRef，两个引用空间互不混用。
// 状态字段的比较与记录顺序固定为 route、purpose、clarified。
const FLOW_STATE_FIELDS = ['route', 'purpose', 'clarified']

function flowStateSnapshotOf(state) {
  return { route: state.route, purpose: state.purpose, clarified: state.clarified }
}

function changedFlowFieldsOf(before, after) {
  const changed = []
  for (const field of FLOW_STATE_FIELDS) {
    if (!Object.is(before[field], after[field])) changed.push(field)
  }
  return changed
}

// 内部共享回放（deriveFlowState 与 deriveFlowStateChanges 共用）：自最近一条人类消息起按事件顺序
// 套用每个 gate 结果（直呼 tool-result / run_code 嵌套 sub-call-result 两形态）。onResult 给定时，
// 每个结果事件交回 { gate, outcome, resultIndex（结果事件 DTO 原始下标）, before, after, changedFields }；
// 未给定则只推进状态。推进规则与事件解析口径与原 deriveFlowState 完全一致。
function replayGateState(events, onResult, afterResultIndex = -Infinity) {
  const state = { route: 'none', clarified: false, purpose: 'none' }
  const dtos = eventDtosOf(events)
  if (dtos.length === 0) return state
  let lastHuman = -1
  for (let i = dtos.length - 1; i >= 0; i -= 1) {
    const dto = dtos[i]
    if (dto !== null && typeof dto === 'object' && dto.kind === EVENT.USER && dto.speaker === SPEAKER.HUMAN) {
      lastHuman = i
      break
    }
  }
  if (lastHuman === -1) return state
  const calls = new Map() // callRef / subCallRef → gate（route、purpose、clarify）
  // 调用参数取 gate：args 可能是 JSON 字符串，也可能是已解析对象（适配器原样透传）。
  const gateOfArgs = (args) => {
    let parsed = null
    if (typeof args === 'string' && args.length > 0) {
      try { parsed = JSON.parse(args) } catch (error) { return null }
    } else if (args !== null && typeof args === 'object') {
      parsed = args
    }
    if (parsed === null || typeof parsed !== 'object') return null
    return typeof parsed.gate === 'string' ? parsed.gate : null
  }
  // 结果文本取 JSON：闸门工具的返回值整体序列化在首个文本块里（DTO.text 即首块文本），解析失败即跳过。
  const resultOfText = (text) => {
    if (typeof text !== 'string' || text === '') return null
    let parsed = null
    try { parsed = JSON.parse(text) } catch (error) { return null }
    return parsed !== null && typeof parsed === 'object' ? parsed : null
  }
  // 旧结果仍参与末态推导，只为需报告的结果构造前后快照。
  const applyAndReport = (dto, gate) => {
    const result = resultOfText(dto.text)
    if (onResult === undefined || dto.index <= afterResultIndex) {
      applyGateOutcome(state, gate, result)
      return
    }
    const before = flowStateSnapshotOf(state)
    applyGateOutcome(state, gate, result)
    const after = flowStateSnapshotOf(state)
    const outcome = result !== null && typeof result.outcome === 'string' ? result.outcome : ''
    onResult({ gate, outcome, resultIndex: dto.index, before, after, changedFields: changedFlowFieldsOf(before, after) })
  }
  for (let i = lastHuman + 1; i < dtos.length; i += 1) {
    const dto = dtos[i]
    if (dto === null || typeof dto !== 'object') continue
    // 形态一：普通直呼——调用事件登记 gate，结果事件交回结果。
    if (dto.kind === EVENT.TOOL_CALL) {
      if (dto.name !== GATE_TOOL || typeof dto.callRef !== 'string') continue
      const gate = gateOfArgs(dto.args)
      if (gate !== null) calls.set(dto.callRef, gate)
      continue
    }
    if (dto.kind === EVENT.TOOL_RESULT) {
      if (typeof dto.callRef !== 'string' || !calls.has(dto.callRef)) continue
      applyAndReport(dto, calls.get(dto.callRef))
      continue
    }
    // 形态二：run_code 内嵌套调用——子调用开始事件登记 gate，子调用结果事件交回结果。
    if (dto.kind === EVENT.SUB_CALL_START) {
      if (dto.name !== GATE_TOOL || typeof dto.subCallRef !== 'string') continue
      const gate = gateOfArgs(dto.args)
      if (gate !== null) calls.set(dto.subCallRef, gate)
      continue
    }
    if (dto.kind === EVENT.SUB_CALL_RESULT) {
      if (typeof dto.subCallRef !== 'string' || !calls.has(dto.subCallRef)) continue
      applyAndReport(dto, calls.get(dto.subCallRef))
    }
  }
  return state
}

function deriveFlowState(events, gateRuntime) {
  return replayGateState(events, undefined)
}

// 状态差量：按事件顺序只返回状态确有变化的 gate 结果，
// 记录为 { gate, outcome, resultIndex, before, after, changedFields }；
// changedFields 固定按 route、purpose、clarified 顺序，只含实际变化字段。
// 取消不设特例：cancelled 只按 applyGateOutcome 的既有复位规则产生实际字段变化，三项原本全空时无记录。
// skipped、channel-error 与无效结果不改变状态，故不产生记录；普通直呼与 run_code 嵌套两形态均覆盖。
function deriveFlowStateChanges(events, gateRuntime, afterResultIndex) {
  const changes = []
  replayGateState(events, (change) => {
    if (change.changedFields.length > 0) changes.push(change)
  }, afterResultIndex)
  return changes
}

// 复位差量：真人新消息开启新状态窗，上一窗口末态复位为初始态。
// before 取上一窗口末态（deriveFlowState），after 固定为初始态；
// changedFields 按 route、purpose、clarified 顺序，只含实际变化字段；无变化返回 null。
function deriveFlowStateResetChange(events, gateRuntime) {
  const before = deriveFlowState(events, gateRuntime)
  const after = { route: 'none', purpose: 'none', clarified: false }
  const changedFields = changedFlowFieldsOf(before, after)
  if (changedFields.length === 0) return null
  return { before, after, changedFields }
}


// save_plan/save_probe 合同、校验与渲染已拆至 lib。

// 工具集判定（真实工具集 tools.schemas，restrict 后非折叠；目录判定保留为 schemas 不可得时的回落）。
// 元素支持两种形状：字符串工具名、{ name } 对象（装配目录/工具集均为对象形状）。
// 写工具名集合（冻结）：目录判定、planner、child 只读、main 路由四处共用；apply_patch 同为写操作。
const WRITE_TOOL_NAMES = Object.freeze(new Set(['write', 'edit', 'apply_patch']))

function catalogHasWriteTools(tools) {
  if (!Array.isArray(tools)) return false
  return tools.some((tool) =>
    (typeof tool === 'string' && WRITE_TOOL_NAMES.has(tool)) ||
    (tool !== null && typeof tool === 'object' && WRITE_TOOL_NAMES.has(tool.name)))
}

// 只读子代理回退判定：供真实 schemas 不可得且目录未折叠时使用；目录非空且不含 write/edit，不等同角色权限。
function isReadOnlyChildByCatalog(tools) {
  return Array.isArray(tools) && tools.length > 0 && !catalogHasWriteTools(tools)
}

// 工具集判定：真实工具集（tools.schemas，restrict 后非折叠）是否含 write/edit——
// 含 write/edit=可写（executor），无 write/edit=只读（probe/reviewer）。
// 形状约定与 catalogHasWriteTools 同（字符串元素 / { name } 对象）；非数组 → false。
function schemasHasWriteTools(schemas) { return catalogHasWriteTools(schemas) }

// 工具集判定：真实工具集是否含指定工具名（save_probe 信号：仅主会话与认领的 probe 子代理注册）。
// 形状约定同上；非数组 → false。
function schemasHasTool(schemas, toolName) {
  if (!Array.isArray(schemas)) return false
  return schemas.some((tool) =>
    (typeof tool === 'string' && tool === toolName) ||
    (tool !== null && typeof tool === 'object' && tool.name === toolName))
}

// ptc 折叠目录判定：ptc 模式下 wireSchemas 塌缩为仅 [run_code]——折叠点在被装配的
// @deepseek-ai/dsh-tool-registry-ptc 包的 schemas 声明（本仓只按包名描述，不记宿主固定行号）。
// 判定口径与 catalogIsCollapsed 逐条对应：工具集非数组或长度不为 1 → 不折叠；唯一元素是 run_code
// （字符串或对象 {name:'run_code'}）即视为折叠，即「仅剩 run_code 即视为折叠」。折叠时目录信号不可用
// （executor/reviewer/probe 目录同为 [run_code]，目录无 write/edit 不代表只读角色）→ 只读判定改用真实
// 工具集（schemas(agent) 不受折叠影响）：含 write/edit=可写（executor），无 write/edit=只读（probe/reviewer），
// reviewer 的 write/edit 由目录层 deny 兜底。
function catalogIsCollapsed(tools) {
  if (!Array.isArray(tools) || tools.length !== 1) return false
  const only = tools[0]
  return (typeof only === 'string' && only === 'run_code') ||
    (only !== null && typeof only === 'object' && only.name === 'run_code')
}

// ① subagent_probe 分支：明确按 main/planner/child 角色单点判定。
// 探查者仅主会话可委派——planner 与其它 child 都必须在运行时第二道防线拒绝，
// 直呼/listener 和 run_code 组判定统一走本函数，避免 toolFilter 漏洞造成递归委派。
// planner 文案必须引导「申请继续探查」；其它 child 保持只读角色文案。
function subagentProbeGateReason(exec, role) {
  const roleKind = typeof role === 'string' ? role : role !== undefined && role !== null && typeof role.kind === 'string' ? role.kind : 'child'
  if (roleKind === 'planner') {
    return '规划子代理不得委派探查者：subagent_probe 仅主会话可用。请用 read/glob/grep 自行核对；确有缺口时输出「申请继续探查：<待查项> — <原因>」，由主会话派探查者并把线索文件路径转达给你'
  }
  if (roleKind !== 'main') {
    return '只读子代理不得委派探查者：subagent_probe 仅主会话可用；请保持当前角色的只读边界'
  }
  // 委派工具参数表里已无后台标志（dsh-tool-subagent 只暴露 cwd/description/prompt 与
  // 可选模型项）：委派恒立即返回 subagentId 并另发完成通知；后台约束在宿主层，本闸门只做名称级放行。
  return null
}

// shell 写命令的只读角色拒绝文案（唯一实现，planner/探查者/验收复核者 × pwsh/bash 共六格；
// 六格基础拒句与重构前逐字一致，固定依据后缀由 withShellEvidence 统一追加。只处理 pwsh/bash 且确实命中既有 mutation 判定的调用；role 只接受
// planner/probe/reviewer，其余（含未知角色、非 shell 工具、只读命令）一律返回 null。
// write/edit 分支与本函数无关，各自 GateReason 内逐字保留。
function withShellEvidence(reason, name, evidence) {
  if (evidence === null) return reason
  const hit = evidence.value === '' ? '' : ' 命中 ' + evidence.value
  return reason + '；触发依据：' + name + ' ' + evidence.rule + hit
}

function shellMutationReason(role, exec) {
  const dto = toolExecutionOf(exec)
  let label = null
  if (role === 'planner') label = '规划子代理'
  else if (role === 'probe') label = '探查者'
  else if (role === 'reviewer') label = '验收复核者'
  if (label === null) return null
  if (dto.toolName === 'pwsh') {
    const evidence = pwshMutationEvidence(exec)
    return evidence === null ? null : withShellEvidence(label + '只读：pwsh 仅限只读探查命令，禁止创建/修改/删除文件', 'pwsh', evidence)
  }
  if (dto.toolName === 'bash') {
    const evidence = bashMutationEvidence(exec)
    return evidence === null ? null : withShellEvidence(label + '只读：bash 仅限只读探查命令，禁止创建/修改/删除文件', 'bash', evidence)
  }
  return null
}

// 子代理控制工具硬闸：仅主会话可用；保持纯函数以供直呼与 run_code 组判定复用。
function childControlGateReason(exec) {
  const dto = toolExecutionOf(exec)
  if (dto.toolName !== 'send_message') return null
  return '子代理禁止调用 send_message：仅主会话可用'
}

// ② planner 分支（plannerGateReason；自 apply 内提取的纯部分）：write/edit → shell 写命令
// （shellMutationReason）→ job_output → 预算；不含 run_code（由调用方处理）。
function plannerGateReason(exec, events, exploreBudget) {
  const dto = toolExecutionOf(exec)
  const controlReason = childControlGateReason(exec)
  if (controlReason !== null) return controlReason
  if (WRITE_TOOL_NAMES.has(dto.toolName)) {
    return '规划子代理只读：方案经 save_plan 落盘，其余写入一律禁止'
  }
  const shellReason = shellMutationReason('planner', exec)
  if (shellReason !== null) return shellReason
  if (dto.toolName === 'job_output') {
    const outputReason = jobOutputGateReason(exec)
    if (outputReason !== null) return outputReason
  }
  if (!FREE_TOOLS.has(dto.toolName) && !isRunCodeSubCall(exec)) {
    const used = toolCallsSinceUser(events !== undefined ? events : [], FREE_TOOLS)
    if (budgetExceeded(used + 1, exploreBudget)) {
      return budgetExhaustedReason(Math.min(used, exploreBudget), exploreBudget)
    }
  }
  return null
}

// ③ child 只读块（childReadonlyGateReason；自 apply 内提取的纯部分）：write/edit → shell 写命令
// （shellMutationReason，probe 布尔选角色）→ job_output；不含 run_code。
function childReadonlyGateReason(exec, probe) {
  const dto = toolExecutionOf(exec)
  const controlReason = childControlGateReason(exec)
  if (controlReason !== null) return controlReason
  if (WRITE_TOOL_NAMES.has(dto.toolName)) {
    return probe ? '探查者只读：探查不修改任何文件，write/edit 一律禁止（工具目录判定）' : '验收复核者只读：验收复核不修改任何文件，write/edit 一律禁止（工具目录判定）'
  }
  const shellReason = shellMutationReason(probe ? 'probe' : 'reviewer', exec)
  if (shellReason !== null) return shellReason
  if (dto.toolName === 'job_output') return jobOutputGateReason(exec)
  return null
}

// 适用该闸门的角色不允许前台等待；增量读取与作业 ID 交宿主处理。
function jobOutputGateReason(exec) {
  const dto = toolExecutionOf(exec)
  // arguments 只认对象态（字符串态不解析、其它态按缺失），job_output 的 wait 同样按缺失处理。
  const args = dto.argsState === ARGS_STATE.VALUE ? dto.argsValue : undefined
  // 闸门 1：禁止 wait: true 前台等待（参数不可解析时跳过，运行时瀑布兜底）
  if (args !== undefined && args !== null && typeof args === 'object' && args.wait === true) {
    return 'job_output 禁止带 wait: true 前台等待。请省略 wait 参数或设 wait: false，job 完成后会收到通知'
  }
  return null
}

// list_agents 主会话防轮询闸门（v0.4.0）：同锚点周期内第二次调用拒绝（首次放行）。
// 无参数键，按调用行为计数：pollGuardCounters 为 Map<sessionId, Set<'list_agents'>>。
// 只读查重；写入侧唯一位点是 recordPollGuardCall；vExec 无 agent（组判定成员）时
// 跳过查重（运行时瀑布重入兜底）。
function pollGuardGateReason(exec, pollGuardCounters) {
  const dto = toolExecutionOf(exec)
  const name = dto.toolName
  if (name !== 'list_agents') return null
  const execAgent = dto.agentRef
  const header = execAgent !== undefined && execAgent !== null && execAgent.session !== undefined && execAgent.session !== null ? execAgent.session.header : undefined
  const sessId = header !== undefined && header !== null ? header.id : undefined
  if (typeof sessId === 'string' && pollGuardCounters !== undefined && pollGuardCounters !== null) {
    const called = pollGuardCounters.get(sessId)
    if (called !== undefined && called !== null && called.has(name)) {
      return '禁止轮询子代理状态，停止操作并等待子代理通知'
    }
  }
  return null
}
// list_agents 放行后的计数器记录（唯一写入位点；仅主会话路径调用）。
function recordPollGuardCall(agent, exec, counters) {
  const dto = toolExecutionOf(exec)
  if (dto.toolName !== 'list_agents') return false
  const header = agent !== undefined && agent !== null && agent.session !== undefined && agent.session !== null ? agent.session.header : undefined
  const sessId = header !== undefined && header !== null ? header.id : undefined
  if (typeof sessId !== 'string') return false
  if (counters === undefined || counters === null) return false
  let called = counters.get(sessId)
  if (called === undefined) { called = new Set(); counters.set(sessId, called) }
  called.add(dto.toolName)
  return true
}

// 仅报告本 apply 的回退计数。精确角色认领不消费此计数，不能据它判断宿主任务状态。
function probeDisposalWarning(remaining) {
  if (!Number.isInteger(remaining) || remaining <= 0) return null
  return '委派方会话销毁时，仍有 ' + remaining + ' 个记录未通过计数回退路径认领；该计数不能判断探查者是否已启动或后台任务是否已取消。'
}

// ④ 主会话段（mainGateReason；自 apply 内提取的纯部分，分支顺序逐字同序）：
//    ask → write/edit → cordis 2 只读 → pwsh/bash → planToolName
//    → save_probe 分支保持不变（route=plan + purpose∈{refine,redo} + clarified）
//    → subagent 族 → run_code（调 runCodeGroupDenyReason，depth+1）
//    → job_output（仅 wait 检查）→ null。
//    save_plan 不受路由态限制：无显式分支，由本函数兜底 return null 任意路由态放行
//    （受限规划工件：仅写 cwd/.extra-plan 固定形状 Markdown，内容闸门与规划子代理同一实现）。
//    gateCtx: { events, planToolName, pollGuardCounters, runcodeCatchGate, getAgents(可选), messageTargetIdOf(arguments)(可选), gateRuntime }（gateRuntime 必填）。
//    targetPresetOf(targetId)(可选) 是同步回调，返回预设名 string：缺省或返回 null 视为无法判定，按 fail-open 放行。
function mainGateReason(state, exec, gateCtx) {
  const dto = toolExecutionOf(exec)
  const ctxPkg = gateCtx !== undefined && gateCtx !== null ? gateCtx : {}
  const gateRuntime = ctxPkg.gateRuntime
  if (gateRuntime === undefined || gateRuntime === null) {
    throw new Error('extra-plan: mainGateReason 需要本次 apply 的 gateRuntime（config.gateWords）；helper 不得自建默认词表')
  }
  const events = ctxPkg.events !== undefined && ctxPkg.events !== null ? ctxPkg.events : []
  const planToolName = typeof ctxPkg.planToolName === 'string' && ctxPkg.planToolName !== '' ? ctxPkg.planToolName : 'subagent_plan'
  state = state !== undefined && state !== null ? state : { route: 'none', clarified: false, purpose: 'none' }
  const name = dto.toolName
  if (name === ASK_TOOL) {
    // 1b：普通 ask_user_question 的选项标签推断与结构校验整体退场（选项由 extra_plan_gate 生成）；
    // 主会话侧的闸门判定在 extra_plan_gate 工具内完成，这里直接放行以免形成死锁。
    return null
  }
  if (WRITE_TOOL_NAMES.has(name)) {
    // route 非 main 即拒：main 才允许主会话直接动手，plan 走规划子代理，executor 走执行者委派。
    if (state.route !== 'main') {
      return routeDenyReason('write/edit', state, gateRuntime)
    }
    return null
  }
  // cordis（官方工具集，只读引用）：宿主只注册一个只读工具 cordis_inspect（list 语义 = query 省略）。
  if (name === 'cordis_inspect') {
    return null
  }
  const shellEvidence = name === 'pwsh' ? pwshMutationEvidence(exec) : name === 'bash' ? bashMutationEvidence(exec) : null
  if (shellEvidence !== null) {
    if (state.route !== 'main') return withShellEvidence(routeDenyReason(name, state, gateRuntime), name, shellEvidence)
    return null
  }
  if (name === planToolName || name === 'save_probe') {
    if (state.route !== 'plan' || state.clarified !== true || (state.purpose !== 'refine' && state.purpose !== 'redo')) {
      return planDenyReason(name, state, gateRuntime)
    }
    // 委派工具参数表里已无后台标志：规划子代理的续轮由宿主 continuable 后端固定为
    // 立即返回加通知，前台等待不存在，故只保留路由态判定。
    return null
  }
  if (name === 'subagent' || name === 'subagent_fork' || name === 'workflow' || name === 'ralph' || name === 'subagent_review') {
    if (state.route !== 'executor') {
      return executorDenyReason(name, state, gateRuntime)
    }
    // 委派工具参数表里已无后台标志：subagent/subagent_review 恒为立即返回 subagentId
    // 加完成通知，后台约束在宿主层，本处只保留路线判定。
    return null
  }
  // 主会话向 running 目标的 send_message 拒绝；list_agents 同锚点防轮询。
  if (name === 'send_message') {
    // 主会话调用者：目标 running → 拒；idle/未驻留/agents 服务不可用 → 放行
    // （未驻留或已回收目标由宿主 coldResume NOT_RESUMABLE 自拒）。
    // messageTargetIdOf 的入参契约是原始 arguments（字符串态即原文、对象态即原引用）：
    // 按 argsState 还原该原值，缺失/其它态等价于 undefined。
    const smArgs = dto.argsState === ARGS_STATE.VALUE ? dto.argsValue : dto.argsState === ARGS_STATE.TEXT ? dto.argsText : undefined
    // 可选回调优先读取 send_message.agent 的本轮解析 ID；不含共享安全核心。
    // 目标 ID 只经 messageTargetIdOf 解析；未提供该回调时 targetId 为 null（跳过 running 判定，按 fail-open 放行）。
    const targetId = typeof ctxPkg.messageTargetIdOf === 'function' ? ctxPkg.messageTargetIdOf(smArgs) : null
    if (typeof ctxPkg.getAgents === 'function') {
      const agents = ctxPkg.getAgents()
      if (agents !== undefined && agents !== null && typeof agents.get === 'function') {
        if (typeof targetId === 'string') {
          const target = agents.get(targetId)
          if (target !== undefined && target !== null && target.status === 'running') {
            return '子代理running中，禁止打扰'
          }
        }
      }
    }
    // 执行者目标路线闸门：running 拒绝独立保留在上（文案与顺序不变），本判定只在 route 非 executor 时生效；
    // 目标预设取 targetPresetOf 的同步结论，回调缺省或返回 null（无法判定）一律 fail-open 放行。
    // 文案写死单行，不进 gateWords。
    if (typeof ctxPkg.targetPresetOf === 'function' && state.route !== 'executor' && typeof targetId === 'string') {
      if (ctxPkg.targetPresetOf(targetId) === EXECUTOR_PRESET_ID) {
        return '执行者目标仅在执行者执行路线下可发送：请先调用 extra_plan_gate 并传入 gate = route，让用户选择执行者路线后再向该执行者发送'
      }
    }
    return null
  }
  if (name === 'list_agents') return pollGuardGateReason(exec, ctxPkg.pollGuardCounters)
  if (name === 'run_code') {
    return runCodeGroupDenyReason(state, exec, { kind: 'main' }, { events, planToolName, pollGuardCounters: ctxPkg.pollGuardCounters, getAgents: ctxPkg.getAgents, messageTargetIdOf: ctxPkg.messageTargetIdOf, targetPresetOf: ctxPkg.targetPresetOf, runcodeCatchGate: ctxPkg.runcodeCatchGate, gateRuntime })
  }
  if (name === 'job_output') return jobOutputGateReason(exec)
  return null
}

// 组判定：run_code 拆解 → 逐成员走「与直呼完全相同的闸门」→ 聚合拒绝。
// state：主会话 flow state（role.kind==='main' 时必传；其它角色忽略）；缺省归一化为
// { route:'none', clarified:false, purpose:'none' }。
// role：{ kind:'main' } | { kind:'planner' } | { kind:'child', readOnly:boolean, probe:boolean }。
// gateCtx: { events, planToolName, pollGuardCounters, runcodeCatchGate, getAgents(可选), messageTargetIdOf(arguments)(可选), gateRuntime }（gateRuntime 必填）。
// 缺省：events:[]、planToolName:'subagent_plan'、pollGuardCounters:new Map()、
// exploreBudget:DEFAULT_EXPLORE_BUDGET、runcodeCatchGate:false；getAgents 不设缺省（undefined 即 fail-open 放行）；
// gateRuntime 必须由调用方显式传入（词表唯一值源是 config.gateWords，helper 无默认词表）。
// 多调用容错硬闸门：成员逐项判定之后、聚合之前执行 runCodeCatchGateReason（教学式文案）。
// 返回 null=放行；非 null=聚合拒绝文案。
function runCodeGroupDenyReason(state, exec, role, gateCtx) {
  const ctxPkg = {
    events: [],
    planToolName: 'subagent_plan',
    pollGuardCounters: new Map(),
    exploreBudget: DEFAULT_EXPLORE_BUDGET,
    runcodeCatchGate: false,
    ...(gateCtx !== undefined && gateCtx !== null ? gateCtx : {}),
  }
  const st = state !== undefined && state !== null
    ? state
    : { route: 'none', clarified: false, purpose: 'none' }
  const r = role !== undefined && role !== null && typeof role === 'object' && typeof role.kind === 'string' ? role : { kind: 'main' }
  const roleKind = r.kind
  const members = []
  const denies = []
  const code = runCodeTextOf(exec)
  const decomposed = decomposeRunCode(code)
  for (const member of decomposed.members) {
    members.push(member)
    if (member.name === 'run_code' && member.kind === 'tool') {
      denies.push({ member, reason: 'run_code 不支持脚本套脚本，请在同一脚本中直接调用所需工具' })
      continue
    }
    const vExec = member.kind === 'bare-write'
      ? { name: 'write', bare: true, hints: member.hints, arguments: {}, sub: true }
      : { name: member.name, arguments: member.argsParsed ? member.args : member.argsText, sub: true }
    let reason = roleKind !== 'main' ? childControlGateReason(vExec) : null
    if (reason === null && ctxPkg.controlOnly !== true && member.name === 'subagent_probe') {
      reason = subagentProbeGateReason(vExec, roleKind)
    } else if (reason === null && ctxPkg.controlOnly !== true && member.kind === 'bare-write') {
      // 裸写成员按角色分流：只读角色的拒绝文案与共享文案逐字一致（hits 拼写同一口径）；
      // 主会话走 write/edit 闸门（routeDenyReason 文案）；
      // 执行者（child 非只读）豁免。
      if (roleKind === 'planner' || (roleKind === 'child' && r.readOnly === true)) {
        const h = member.hints
        reason = `只读角色仅允许只读探查：run_code 代码命中写模式特征 ${h.length} 处（${h.slice(0, 3).join('、')}${h.length > 3 ? ' 等' : ''}）。请改用 read/glob/grep 或 shell 只读命令`
      } else if (roleKind === 'main') {
        reason = mainGateReason(st, vExec, ctxPkg)
      } // 执行者豁免：reason 保持 null
    } else if (reason === null && ctxPkg.controlOnly !== true && roleKind === 'planner') {
      reason = plannerGateReason(vExec, ctxPkg.events !== undefined ? ctxPkg.events : [], ctxPkg.exploreBudget)
    } else if (reason === null && ctxPkg.controlOnly !== true && roleKind === 'child') {
      reason = r.readOnly === true ? childReadonlyGateReason(vExec, r.probe === true) : null
    } else if (reason === null && ctxPkg.controlOnly !== true) {
      reason = mainGateReason(st, vExec, ctxPkg)
    }
    if (reason !== null) denies.push({ member, reason })
  }
  if (ctxPkg.controlOnly !== true && ctxPkg.runcodeCatchGate === true) {
    const catchReason = runCodeCatchGateReason(code)
    if (catchReason !== null) denies.push({ member: { kind: 'catch', name: 'run_code' }, reason: catchReason })
  }
  if (ctxPkg.controlOnly !== true && roleKind === 'planner') {
    const siteCount = runCodeSiteCount(code)
    if (siteCount > ctxPkg.exploreBudget) denies.push({ member: { kind: 'cap', name: 'run_code' }, reason: `run_code 静态调用点 ${siteCount} 处超过单实例子调用上限 ${ctxPkg.exploreBudget}（exploreBudget）：请拆分多个 run_code 或减少单次调用点` })
    // 预算耗尽白名单把关——budgetExceeded(toolCallsSinceUser(events, FREE_TOOLS)+1, exploreBudget) 时，
    // run_code 工具组必须成员组非空且全部 ∈ FREE_TOOLS 才放行；空组/动态访问（decomposeRunCode 置 dynamic）/
    // 任何非 FREE_TOOLS 成员（含嵌套 run_code、bare-write）→ 拒绝（保守）。拒绝文案=预算耗尽原文+动态拼接白名单。
    const budgetUsed = toolCallsSinceUser(ctxPkg.events !== undefined ? ctxPkg.events : [], FREE_TOOLS)
    if (budgetExceeded(budgetUsed + 1, ctxPkg.exploreBudget)) {
      const allFree = decomposed.dynamic !== true && decomposed.members.length > 0 && decomposed.members.every((m) => FREE_TOOLS.has(m.name))
      if (!allFree) {
        denies.push({ member: { kind: 'budget', name: 'run_code' }, reason: budgetExhaustedReason(Math.min(budgetUsed, ctxPkg.exploreBudget), ctxPkg.exploreBudget) + ` 预算耗尽后 run_code 仅可调用 ${[...FREE_TOOLS].join('/')}，其他工具均不放行` })
      }
    }
  }
  if (denies.length === 0) return null
  return aggregateRunCodeDenyReason(members, denies)
}

// 聚合报错（统一格式，任何一次组判定拒绝均用此格式；子文案逐字不变）：
// header 一行（组规模 + 触发明细计数 + 「全通过才放行」语义）+ 逐行 `- <标签>: <子文案>`；
// 标签规则：普通成员=工具名；裸写=`write（裸写特征：<hints 顿号连接>）`；
// 参数不可解析=`<工具名>（参数不可解析）`；行序=组员顺序（展平后）；子文案来自闸门函数原返回值；catch/cap/budget 直接取成员 name。
function aggregateRunCodeDenyReason(members, denies) {
  const lines = [`run_code 拆解预审未通过：工具组共 ${members.length} 项（去重后），${denies.length} 项触发闸门，任一触发即整体拒绝：`]
  for (const d of denies) {
    if (d.member.kind === 'catch') { lines.push(`- ${d.member.name}: ${d.reason}`); continue }
    if (d.member.kind === 'cap') { lines.push(`- ${d.member.name}: ${d.reason}`); continue }
    if (d.member.kind === 'budget') { lines.push(`- ${d.member.name}: ${d.reason}`); continue }
    let label = d.member.name
    if (d.member.kind === 'bare-write') label = `write（裸写特征：${d.member.hints.join('、')}）`
    else if (!d.member.argsParsed) label = `${d.member.name}（参数不可解析）`
    lines.push(`- ${label}: ${d.reason}`)
  }
  return lines.join('\n')
}





// run_code 静态 helper 单向接线：工厂无参，静态规则由模块内纯函数自持，不再由根注入依赖。
const {
  decomposeRunCode,
  runCodeCatchGateReason,
  collectRunCodeSites,
  runCodeSiteCount,
  isRunCodeSubCall,
  runCodeDispatchCapText,
} = createRunCodeStatic()

export {
  FREE_TOOLS, ASK_TOOL,
  routeDenyReason, planDenyReason, executorDenyReason, applyGateOutcome,
  isBootstrapPhase, filterBootstrapContextDecision, dedupeProjectedContextDecision,
  deriveFlowState, deriveFlowStateChanges, deriveFlowStateResetChange, eventDtosOf,
  catalogHasWriteTools, isReadOnlyChildByCatalog, schemasHasWriteTools, schemasHasTool, catalogIsCollapsed,
  subagentProbeGateReason, shellMutationReason, childControlGateReason, plannerGateReason, childReadonlyGateReason, jobOutputGateReason,
  pollGuardGateReason, recordPollGuardCall, probeDisposalWarning, mainGateReason, runCodeGroupDenyReason, aggregateRunCodeDenyReason,
  decomposeRunCode, runCodeCatchGateReason, collectRunCodeSites, runCodeSiteCount, isRunCodeSubCall, runCodeDispatchCapText,
}
