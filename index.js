// dsh-extra-plan 入口：route/purpose/clarified 三锚点、extra_plan_gate 闸门入口、子角色、A/C/M 投影、
// save 工件、探查预算、模型路由、按 session 隔离的 usage 与宿主事件契约。
// 当前本地契约紧邻决策实现；架构与历史见 pe-test/docs/ai-概览.md、ai-机制设计.md、
// ai-宿主耦合台账.md 及历史归档。
// 本模块不安装独立的规划模式；save_plan 仅是受限的工作工件例外。
// 配置值来自宿主 live source；此处注释不是第二个真源。


// tool:read 的内置兜底文案（预设 agent.cordis.yml 无该键；这是 F 段 read 文案的唯一活源）。
// 除代码外用中文；要点保留：工具名 read 与程序内 tools.read(...) 调用形态、file_path 必填。
// 参数默认值与返回形状由宿主 read 契约（dsh-tool-fs）单独承载，不写进本文案。
// 与宿主 read 契约的人工核对见台账 HS26。
const BOOTSTRAP_READ_HINT_FALLBACK = [
  'run_code 调用 read 示例：',
  "try {inspect(await tools.read({file_path:'README.md'}))} catch (e) {inspect(String(e))}"
].join('\n')

// 路由/目的 ask 的关键词唯一真源是 YAML（config.gateWords，见 agent.cordis.yml）：
// JS 侧只有字段规格、派生与严格校验（lib/gate-words.js），没有内置词值、没有默认词表。
// 每次 apply 现场 createGateRuntime(cfg.gateWords) 建立本 agent scope 的词表，并作为
// 显式参数贯穿全部 helper、状态机与闸门（helper 不得自建默认词表、不得改走模块全局）。
// 供场景测试直接复用（消除"复制品"漂移）。模块顶层无副作用，纯 Node 可 import。
export const decisions = {
  FREE_TOOLS,
  PWSH_MUTATION,
  BASH_MUTATION,
  PWSH_BARE_WORDS,
  BASH_BARE_WORDS,
  bashCommandOf,
  bashMutationMatches,
  isSubagentChild,
  isExplicitRoute,
  isExplicitEffort,
  isLiveDelegation,
  isBootstrapPhase,
  filterBootstrapContextDecision,
  dedupeProjectedContextDecision,
  pwshCommandOf,
  pwshMutationMatches,
  catalogHasWriteTools,
  isReadOnlyChildByCatalog,
  catalogIsCollapsed,
  schemasHasWriteTools,
  schemasHasTool,
  deriveFlowState,
  applyGateOutcome,
  toolCallCount,
  toolCallsSinceUser,
  withPlannerPromptSuffix,
  BUDGET_REMINDER_THRESHOLD,
  budgetNoticeText,
  withBudgetNotice,
  budgetReminderText,
  budgetReminderMessage,
  budgetReminderSent,
  budgetExhaustedReason,
  budgetExceeded,
  dispatchNoticeMarker,
  dispatchNoticeText,
  dispatchNoticeMessage,
  routeDenyReason,
  planDenyReason,
  executorDenyReason,
  sanitizeTaskName,
  timestamp,
  renderSavePlan,
  PROBE_LIMITS,
  validateProbe,
  renderSaveProbe,
  renderProbeMarkdown,
  extractProbeEvidenceRefs,
  RUNCODE_MUTATION_HINTS,
  codeMutationHints,
  decomposeRunCode,
  runCodeCatchGateReason,
  collectRunCodeSites,
  runCodeSiteCount,
  isRunCodeSubCall,
  runCodeDispatchCapText,
  runCodeGroupDenyReason,
  childControlGateReason,
  subagentProbeGateReason,
  shellMutationReason,
  plannerGateReason,
  childReadonlyGateReason,
  mainGateReason,
  aggregateRunCodeDenyReason,
  jobOutputGateReason,
  pollGuardGateReason,
  recordPollGuardCall,
  probeDisposalWarning,
  resolveAgentRouteSources,
  decidePlannerModelUse,
  PLANNER_PROBE_TIMEOUT_MS,
  PLANNER_BLOCKED_REASON,
  NON_PLANNER_BLOCKED_REASON,
  sortPlannerCandidates,
  CORDIS_PRESENTATION_TOOLS,
  projectAssemblyForPresentation,
  renderFilteredToolsSdk,
  resolveToolsSdkRenderer,
  sdkSchemasForRendering,
  projectSkillCatalogDecision,
}

export const name = 'extra-plan'
export const inject = ['systemPrompt']

import { resolveHostPath, absoluteRoot } from './lib/path-policy.js'
import { profileFacts, pathContextFor, installAnchorOf } from './lib/host/paths.js'
import { additionalWorkspaceRootsOf } from './lib/host/workspace-roots.js'
import { readMainModelSelection } from './lib/host/model-selection.js'
import { SERVICES, serviceGetUncaught, userQuestionsOf } from './lib/host/services.js'
import { targetAgentPresetOf } from './lib/host/agent-identity.js'
import { dispatchNoticeBusOf } from './lib/host/dispatch-notice-bus.js'
import { TOOLS_METHODS, hasToolsMethod, includeRegistry, restrictTools, restrictableNamesOf } from './lib/host/tools.js'
import { createToolSubset } from './lib/host/tool-subset.js'
import { toolExecutionOf } from './lib/host/tool-execution.js'
import { createRuntimeDiagnostics } from './lib/runtime-diagnostics.js'
import { PROBE_LIMITS, sanitizeTaskName, timestamp, renderSavePlan, renderSaveProbe, renderProbeMarkdown, extractProbeEvidenceRefs } from './lib/save-contract.js'
import { validateProbe } from './lib/save-probe-validation.js'
import { atomicCommit, atomicReplace } from './lib/save-persistence.js'
import { createSaveToolFactories } from './lib/save-tool-factories.js'
import { createPlanDraftToolFactories } from './lib/plan-draft-tool.js'
import { createGateToolFactories } from './lib/extra-plan-gate-tool.js'
import { RUNCODE_MUTATION_HINTS, codeMutationHints } from './lib/run-code-static.js'
import { PWSH_MUTATION, BASH_MUTATION, PWSH_BARE_WORDS, BASH_BARE_WORDS, pwshCommandOf, bashCommandOf, pwshMutationMatches, bashMutationMatches } from './lib/shell-mutation.js'
import { DEFAULT_SETTINGS } from './lib/preset-defaults.generated.js'
import { toolCallCount, toolCallsSinceUser, withPlannerPromptSuffix, BUDGET_REMINDER_THRESHOLD, budgetNoticeText, withBudgetNotice, budgetReminderText, budgetReminderMessage, budgetReminderSent, budgetExhaustedReason, budgetExceeded, dispatchNoticeMarker, dispatchNoticeText, dispatchNoticeMessage, dispatchNoticeSent } from './lib/planner-budget.js'
import { causeChainOf } from './lib/runtime-static.js'
import { gateStateNoticeMessage, gateStateNoticeTextsForEvents } from './lib/gate-state-notice.js'
import { createAgentRuntime, isLiveDelegation } from './lib/agent-runtime.js'
import { sessionEvents, isSubagentChild, observeSessionLeaseOf } from './lib/agent-session.js'
import { createModelRouting, resolveCachedRoute, throwIfRouteAborted, isExplicitRoute, isExplicitEffort, resolveAgentRouteSources, decidePlannerModelUse, PLANNER_PROBE_TIMEOUT_MS, PLANNER_BLOCKED_REASON, NON_PLANNER_BLOCKED_REASON, sortPlannerCandidates } from './lib/model-routing.js'
import { FREE_TOOLS, routeDenyReason, planDenyReason, executorDenyReason, applyGateOutcome, isBootstrapPhase, deriveFlowState, filterBootstrapContextDecision, dedupeProjectedContextDecision, catalogHasWriteTools, isReadOnlyChildByCatalog, schemasHasWriteTools, schemasHasTool, catalogIsCollapsed, subagentProbeGateReason, shellMutationReason, childControlGateReason, plannerGateReason, childReadonlyGateReason, jobOutputGateReason, pollGuardGateReason, recordPollGuardCall, probeDisposalWarning, mainGateReason, runCodeGroupDenyReason, aggregateRunCodeDenyReason, decomposeRunCode, runCodeCatchGateReason, collectRunCodeSites, runCodeSiteCount, isRunCodeSubCall, runCodeDispatchCapText } from './lib/gate-decisions.js'
import { CORDIS_PRESENTATION_TOOLS, projectAssemblyForPresentation, renderFilteredToolsSdk, resolveToolsSdkRenderer, sdkSchemasForRendering, toolSdkSchemasOf, projectSkillCatalogDecision, PTC_SECTION_NAME, READ_SECTION_NAME, SDK_SECTION_NAME, sectionOf, hasSection, hasNonEmptySection } from './lib/assembly-presentation.js'
import { createSdkTextCache } from './lib/sdk-text-cache.js'
import { createRuntimeLifecycle } from './lib/runtime-lifecycle.js'
import { GATE_WORD_FIELDS, createGateRuntime } from './lib/gate-words.js'
import { PLANNER_PRESET_ID, EXECUTOR_PRESET_ID, REVIEWER_PRESET_ID, PROBER_PRESET_ID } from './lib/role-contract.js'
import { createLiveConfig } from './lib/live-config.js'
import { developerMessageOf } from './lib/host/llm-message.js'
import { hasAdmittedHumanMessage } from './lib/host/session-events.js'
import { F, toHostSchema } from './lib/host/schema.js'
import { createHostPort, onCommittedStepEnd } from './lib/host/port.js'

const DEFAULT_DIAG_FILE = 'extra-plan-request-errors.jsonl'

// 主插件 Config 对应 id=extra-plan；lib/settings.js 的 Config 对应 id=dsh-extra-plan-settings。
// 二者不复用、不互相导入；settings Config 仍独立维护 13 个 volatile 字段。
export const Config = toHostSchema(F.objectOf({
  gateWords: F.stringDict().required(),
  planTool: F.string().default('subagent_plan'),
  savePlanDir: F.string().default('.extra-plan'),
  plannerModel: F.string().default(DEFAULT_SETTINGS.plannerModel),
  otherAgentModel: F.string().default(DEFAULT_SETTINGS.otherAgentModel),
  plannerReasoningEffort: F.string().default(DEFAULT_SETTINGS.plannerReasoningEffort),
  otherAgentReasoningEffort: F.string().default(DEFAULT_SETTINGS.otherAgentReasoningEffort),
  reviewerUsesPlannerModel: F.boolean().default(DEFAULT_SETTINGS.reviewerUsesPlannerModel),
  exploreBudget: F.number({ min: 1, step: 1 }).default(DEFAULT_SETTINGS.exploreBudget),
  modelProbeTimeoutSeconds: F.number({ min: 1, step: 1, max: 30 }).default(DEFAULT_SETTINGS.modelProbeTimeoutSeconds),
  plannerPromptSuffix: F.string().default(DEFAULT_SETTINGS.plannerPromptSuffix),
  anchoredBootstrap: F.boolean().default(DEFAULT_SETTINGS.anchoredBootstrap),
  creativeMode: F.boolean().default(DEFAULT_SETTINGS.creativeMode),
  runcodeCatchGate: F.boolean().default(DEFAULT_SETTINGS.runcodeCatchGate),
  crossProviderPlannerModel: F.boolean().default(DEFAULT_SETTINGS.crossProviderPlannerModel),
  bootstrapPersona: F.string().default('You are a helpful software engineer assistant.'),
  bootstrapReadHint: F.string().default(BOOTSTRAP_READ_HINT_FALLBACK),
  bootstrapShellTools: F.stringArray().default(['bash', 'pwsh']),
  bootstrapCommonTools: F.stringArray().default(['read']),
  // 无运行期消费者，仅作配置 schema 兼容；带该键时行为不变。
  usageLedger: F.objectOf({
    enabled: F.boolean().default(false),
    path: F.string().default(''),
  }).default({ enabled: false, path: '' }),
  diagFile: F.string().default(DEFAULT_DIAG_FILE),
}))

// ── save_probe/任意工具参数截断 → INVALID_TOOL_ARGUMENTS 整轮致命的限次自愈 ──────
// 机制：宿主 dsh-llm-deepseek（src/translate.ts checkToolArguments）在消息流结束处对每个
// tool-call 参数严格 JSON.parse，失败抛 LlmError('Tool call "<name>": <原因>\n\nReceived arguments:\n<参数原文>',
// 'INVALID_TOOL_ARGUMENTS')；MALFORMED_RESPONSE 只剩协议违规，不再表示工具参数不可解析。该码在宿主
// 默认重试码集（DEFAULT_RETRYABLE_CODES）内。宿主派发 agent/request-finish 时，llm-retry 与本插件
// 同在 waterfall，上游可能短路；到达本监听后，成功等非失败只透传，error/适配器 aborted 才处理。
// 用户取消或异常逃出流时可能在派发前退出，此钩子不兜底。若宿主未得到 retry 动作，不重发失败请求。
// 参数非法时工具 execute 根本不会被调用（解析发生在宿主流层），修复只能
// 落在 request-finish 的失败兜底、不能落在 save_probe 工具内；失败回合工具未执行、无副作用，重试一次是安全的。
// malformedRecovery 为模块级函数（须被导出供回归冒烟直呼，apply 闭包函数无法导出）；
// per-session 重试账本 malformedRetried 按 sessionId 分桶（本插件每个会话各持一份 apply
// 实例，模块级 Map + sessionId 键在「模块共享/每会话独立」两种装载模型下语义一致），
// disposed 时按 sessionId 回收（见 agent/disposed 监听器）。
// 注入形状（按当前宿主源码核实）：developer/message 在已知事件白名单
// （dsh-session lib/types/known-event-types.js L36）；append 必须带 surfaceOp:'append'
// （dsh-session lib/index.js L294-308）；message 需非空 id、role='developer'、source.kind
// 非空字符串、content 数组（同文件 L1151-1176）；纯文本 content 不得带 headerSeq（L246-256）。
// v4 行准入要求
// developer/message 自带 turn/step 且均为 ≥1 的整数，宿主 append 只补 seq/time、绝不补坐标，
// 坐标必须由调用方给出（实机报错为 SessionFormatError: developer/message turn must be a
// non-negative safe integer）；关系校验 companion 未挂载于活动 profile，故只需满足行准入。
// source 同须用生产者自有 kind，v4 禁止旧包裹形状（kind 取旧兜底值 plugin + plugin 包名字段）；本插件统一 plugin:dsh-extra-plan。
const MALFORMED_RETRY_HINT = '你上一次的某个工具调用参数在传输中被截断，宿主侧无法把参数解析成合法 JSON，本次请求以 INVALID_TOOL_ARGUMENTS 失败，该工具未执行、没有产生任何副作用。请在重试时压缩并重写该工具调用的参数：缩短长文本与证据列表、只保留核实结论必需的行号/数值/文案，确保参数是完整合法的 JSON，再原样重发同一调用。'

// sessionId → Set('turn:step')：同一回合同一步只兜底 1 次（防重试死循环）。
const malformedRetried = new Map()

// 判定链：① 仅明确的工具参数不可解析才兜底（code=INVALID_TOOL_ARGUMENTS 且 message 为
// 宿主 translate.ts 的 'Tool call "<name>": …\n\nReceived arguments:\n<参数原文>' 形态）；② signal.aborted 绝不干扰用户取消；
// ③ agent.session.header.id 非字符串不干预；④ 同 (turn:step) 已兜底过则不重复；
// ⑤ 首次命中：记账 + 注入中文 developer 提示（模型在重试请求中可见），注入失败只吞掉、
// 不阻断自愈；⑥ 返回 { kind: 'retry' } → dsh-agent-loop 重试该步。任何意外异常一律
// 返回 null 透传（自愈兜底绝不放大故障）。
function malformedRecovery(payload) {
  try {
    if (payload === undefined || payload === null || typeof payload !== 'object') return null
    const failure = payload.failure
    // 0.3.0 判据：code 必须是 INVALID_TOOL_ARGUMENTS（工具参数不可解析的唯一抛出码，协议违规才是
    // MALFORMED_RESPONSE），且 message 必须是宿主原文形态 Tool call "<name>": <原因>\n\nReceived arguments:\n<参数原文>。
    // 参数正常但 schema 校验失败走 'Validation failed for tool ...'，前缀不匹配故不进入自愈（重发同一调用无意义）。
    if (failure === undefined || failure === null || failure.code !== 'INVALID_TOOL_ARGUMENTS') return null
    if (typeof failure.message !== 'string' || !/^Tool call "[^"]+":[\s\S]*?\n\nReceived arguments:\n/.test(failure.message)) return null
    if (payload.signal !== undefined && payload.signal !== null && payload.signal.aborted) return null
    const agent = payload.agent
    const sessionId = agent !== undefined && agent !== null && agent.session !== undefined && agent.session !== null && agent.session.header !== undefined && agent.session.header !== null
      ? agent.session.header.id
      : ''
    if (typeof sessionId !== 'string' || sessionId === '') return null
    const key = `${payload.turn}:${payload.step}`
    let set = malformedRetried.get(sessionId)
    if (set !== undefined && set.has(key)) return null
    if (set === undefined) {
      set = new Set()
      malformedRetried.set(sessionId, set)
    }
    set.add(key)
    // 坐标防御：v4 行准入要求 developer/message 自带 ≥1 的 turn/step 且宿主 append 不补坐标，
    // 而 request-finish 的 payload 形状为 { agent, turn, step, attemptId, config, reason, usage?, startTime, endTime,
    // retryPolicy, signal }：失败信息在 reason.failure、provider 在 config.provider；个别场景 turn/step 可能
    // 缺坐标或非正整数（防御性判定）——此时跳过注入，但仍返回
    // { kind: 'retry' }，使自愈主路径不因注入条件不满足而失效。
    if (Number.isInteger(payload.turn) && payload.turn >= 1 && Number.isInteger(payload.step) && payload.step >= 1) {
      try {
        const message = developerMessageOf({ content: [{ type: 'text', text: MALFORMED_RETRY_HINT }], source: { kind: 'plugin:dsh-extra-plan' } })
        agent.session.append('developer/message', { turn: payload.turn, step: payload.step, message }, { surfaceOp: 'append' })
      } catch (error) {
        console.warn(`extra-plan: malformed retry hint append failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    return { kind: 'retry' }
  } catch (error) {
    return null
  }
}

// profile 事实、绝对根、hostCapabilities 与路径上下文统一由 lib/host/paths.js 提供：
// profile 事实解析与路径上下文构造统一从 lib/host/paths.js 导入（含 installAnchorOf）。
function resolveDocumentTargetFor(host, agent) {
  const facts = profileFacts(host)
  if (facts.documentState === 'invalid') throw new Error('配置文档事实非法，拒绝热读')
  if (facts.documentState === 'conflict') throw new Error('配置文档事实矛盾，拒绝热读')
  if (facts.documentPath === null || facts.documentCapability === null) return ''
  const context = pathContextFor(host, sessionCwdOf(agent))
  if (context === null) return ''
  return resolveHostPath(context, facts.documentPath, { capability: facts.documentCapability, purpose: 'config-editor' })
}

function sessionCwdOf(agent) {
  const session = agent !== undefined && agent !== null ? agent.session : undefined
  const header = session !== undefined && session !== null ? session.header : undefined
  return header !== undefined && header !== null && typeof header.cwd === 'string' ? header.cwd : ''
}

// 保存类工具的额外工作区根：每次工具 execute 都按当前 exec 的会话身份现取，绝不在 apply 闭包缓存；
// 会话/服务缺失或观察失败时 additionalWorkspaceRootsOf 自身降级为 []。
// 取到候选根后再经 pathContextFor 同口径剔除与主 W（cwd）/ H（hostDataRoot）/ installRoot 重叠的根，
// 只回传剔除后的额外工作区根；pathContextFor 返回 null（无可用 host facts）时按 fail-closed 返回 []。
async function additionalWorkspaceRootsForExec(host, exec) {
  const { agentRef: agent, signal } = toolExecutionOf(exec)
  const session = agent !== undefined && agent !== null ? agent.session : undefined
  const header = session !== undefined && session !== null ? session.header : undefined
  const sessionId = header !== undefined && header !== null ? header.id : undefined
  const cwd = header !== undefined && header !== null && typeof header.cwd === 'string' ? header.cwd : ''
  const roots = await additionalWorkspaceRootsOf(host, sessionId, { cwd, signal })
  const context = pathContextFor(host, cwd, roots)
  return context === null ? [] : context.additionalWorkspaceRoots
}

// 派发通知所用的角色名：只按子代理会话头部的预设身份映射，未知或缺失一律回落通用称呼。
function dispatchNoticeRoleOf(agent) {
  const session = agent !== undefined && agent !== null ? agent.session : undefined
  const header = session !== undefined && session !== null ? session.header : undefined
  const preset = header !== undefined && header !== null ? header.agentPreset : undefined
  if (preset === PLANNER_PRESET_ID) return '规划者'
  if (preset === EXECUTOR_PRESET_ID) return '执行者'
  if (preset === REVIEWER_PRESET_ID) return '验收者'
  if (preset === PROBER_PRESET_ID) return '探查者'
  return '子代理'
}

const { prepareDiagnosticPath, appendDiagnostic, recordAgentError } = createRuntimeDiagnostics({
  sessionCwdOf,
  pathContextFor,
  profileFactsOf: profileFacts,
  absoluteRoot,
  defaultDiagnosticFile: DEFAULT_DIAG_FILE,
})

export { PROBE_LIMITS, extractProbeEvidenceRefs, malformedRecovery, recordAgentError, additionalWorkspaceRootsForExec }

export function apply(ctx, config) {
  const cfg = config !== null && typeof config === 'object' ? config : {}
  // 宿主边界（port 收口）：apply 内一切宿主接触一律经 port，不在本函数内再持有宿主作用域对象。
  const host = createHostPort(ctx)
  // 闸门词表（唯一值源 = 本次 apply 的 YAML config.gateWords）：缺失/非法同步抛出，
  // 阻止该预设被使用（不回退到任何内置旧词）。必须在任何工具/监听器/服务副作用之前求值。
  const gateRuntime = createGateRuntime(cfg.gateWords)
  // prompt variable 注册（当前 agent scope，恰好 6 个）：persona 的 {{extra_plan_*}} 依赖它。
  // provider 返回本次 apply 捕获的值（改 YAML 后普通重启即生效）；effect 随 scope 释放，
  // 不注册全局变量、不跨 apply 缓存。
  host.effect(() => {
    const disposers = []
    const promptVariables = host.promptVariable()
    for (const item of GATE_WORD_FIELDS) {
      const dispose = promptVariables === undefined ? undefined : promptVariables.variable(item.variable, () => gateRuntime.words[item.field])
      if (typeof dispose === 'function') disposers.push(dispose)
    }
    return () => {
      for (const dispose of disposers) dispose()
    }
  })
  const planToolName = typeof cfg.planTool === 'string' ? cfg.planTool : 'subagent_plan'
  const savePlanDir = typeof cfg.savePlanDir === 'string' && cfg.savePlanDir !== '' ? cfg.savePlanDir : '.extra-plan'
  const { defineSavePlan, defineSaveProbe } = createSaveToolFactories({
    savePlanDir,
    atomicCommit,
    atomicReplace,
    getPathContext: (cwd) => pathContextFor(host, cwd),
    getAdditionalWorkspaceRoots: (exec) => additionalWorkspaceRootsForExec(host, exec),
  })
  // edit_plan_draft（草稿修复工具）与 save_plan 并列接线：草稿工厂独立实例，不塞进 save 工厂内部。
  const { defineEditPlanDraft } = createPlanDraftToolFactories({
    savePlanDir,
    atomicCommit,
    atomicReplace,
    getPathContext: (cwd) => pathContextFor(host, cwd),
    getAdditionalWorkspaceRoots: (exec) => additionalWorkspaceRootsForExec(host, exec),
  })
  // ── 配置热读：12 项设置在消费点现场取值 ──────
  // 设置页改 YAML 后同会话即时生效（无需重启）；取值经 mtime+size 变更检测缓存，
  // 文件未变时零读盘零解析，详见 lib/live-config.js。fallbackDefaults = apply 期
  // cfg 快照：既是磁盘不可用/解析失败时的兜底，也是本实例初始值（生产上与该
  // YAML 同源——cfg 就是该文件当时的解析结果）。
  const liveConfig = createLiveConfig({
    // 路径决议：只消费真实ctx服务/可信profile事实生成的精确Host目标；
    // 不把裸 configEditor.documentPath 交给通用H根，也不由普通路径形状自授能力。
    resolveDocumentTarget: (agent) => resolveDocumentTargetFor(host, agent),
    getPathContext: (agent) => pathContextFor(host, sessionCwdOf(agent)),
    fallbackDefaults: {
      plannerModel: typeof cfg.plannerModel === 'string' ? cfg.plannerModel : DEFAULT_SETTINGS.plannerModel,
      otherAgentModel: typeof cfg.otherAgentModel === 'string' ? cfg.otherAgentModel.trim() : DEFAULT_SETTINGS.otherAgentModel,
      plannerReasoningEffort: typeof cfg.plannerReasoningEffort === 'string' ? cfg.plannerReasoningEffort.trim() : DEFAULT_SETTINGS.plannerReasoningEffort,
      otherAgentReasoningEffort: typeof cfg.otherAgentReasoningEffort === 'string' ? cfg.otherAgentReasoningEffort.trim() : DEFAULT_SETTINGS.otherAgentReasoningEffort,
      reviewerUsesPlannerModel: typeof cfg.reviewerUsesPlannerModel === 'boolean' ? cfg.reviewerUsesPlannerModel : DEFAULT_SETTINGS.reviewerUsesPlannerModel,
      exploreBudget: Number.isInteger(cfg.exploreBudget) && cfg.exploreBudget > 0 ? cfg.exploreBudget : DEFAULT_SETTINGS.exploreBudget,
      modelProbeTimeoutSeconds: DEFAULT_SETTINGS.modelProbeTimeoutSeconds,
      plannerPromptSuffix: typeof cfg.plannerPromptSuffix === 'string' ? cfg.plannerPromptSuffix : DEFAULT_SETTINGS.plannerPromptSuffix,
      anchoredBootstrap: typeof cfg.anchoredBootstrap === 'boolean' ? cfg.anchoredBootstrap : DEFAULT_SETTINGS.anchoredBootstrap,
      creativeMode: typeof cfg.creativeMode === 'boolean' ? cfg.creativeMode : DEFAULT_SETTINGS.creativeMode,
      runcodeCatchGate: typeof cfg.runcodeCatchGate === 'boolean' ? cfg.runcodeCatchGate : DEFAULT_SETTINGS.runcodeCatchGate,
      crossProviderPlannerModel: typeof cfg.crossProviderPlannerModel === 'boolean' ? cfg.crossProviderPlannerModel : DEFAULT_SETTINGS.crossProviderPlannerModel,
    },
  })
  // ── 12 项热读：消费点现场取值（全部加括号调用） ──
  const plannerModel = (agent) => liveConfig.get('plannerModel', agent)
  const otherAgentModel = (agent) => liveConfig.get('otherAgentModel', agent)
  const plannerReasoningEffort = (agent) => liveConfig.get('plannerReasoningEffort', agent)
  const otherAgentReasoningEffort = (agent) => liveConfig.get('otherAgentReasoningEffort', agent)
  const reviewerUsesPlannerModel = (agent) => liveConfig.get('reviewerUsesPlannerModel', agent)
  const exploreBudget = (agent) => liveConfig.get('exploreBudget', agent)
  const plannerPromptSuffix = (agent) => liveConfig.get('plannerPromptSuffix', agent)
  const bootstrapOn = (agent) => liveConfig.get('anchoredBootstrap', agent)
  const runcodeCatchGateOn = (agent) => liveConfig.get('runcodeCatchGate', agent)
  const crossProviderPlannerModel = (agent) => liveConfig.get('crossProviderPlannerModel', agent)
  const modelProbeTimeoutSeconds = (agent) => liveConfig.get('modelProbeTimeoutSeconds', agent)
  // creativeMode 三消费点全部改走 live-config getter：C 隐藏集合（shouldHideCreativeCatalog）
  // 与装配投影 hideCordis 两处现场取值，链 = settings 行 override → cfg 快照 → BUILTIN_DEFAULTS。
  const creativeModeOn = (agent) => liveConfig.get('creativeMode', agent)
  const bootstrapPersona = typeof cfg.bootstrapPersona === 'string' ? cfg.bootstrapPersona : 'You are a helpful software engineer assistant.'
  // 变量②：F 段 tool:read 的手写文案；空串/非字符串一律回退内置同文案兜底。
  const bootstrapReadHint = typeof cfg.bootstrapReadHint === 'string' && cfg.bootstrapReadHint !== ''
    ? cfg.bootstrapReadHint
    : BOOTSTRAP_READ_HINT_FALLBACK
  const bootstrapShellTools = new Set(Array.isArray(cfg.bootstrapShellTools) ? cfg.bootstrapShellTools : ['bash', 'pwsh'])
  const bootstrapCommonTools = new Set(Array.isArray(cfg.bootstrapCommonTools) ? cfg.bootstrapCommonTools : ['read'])
  let bootstrapShellMissingWarned = false
  const sdkTextCache = createSdkTextCache()

  // 此处不持有账本工厂与其 {enabled,path} 快照（本处无消费者）。
  // 账本默认路径经 settings root effect 由 Worker 调用 startupArchive：
  // lib/usage-ledger.js 的 LEDGER_DIRECTORY（'logs/dsh-extra-plan'）与 ARCHIVE_FILE_NAME
  // （'extra-plan-usage-ledger.jsonl'）经 Host 路径授权解析为 <host 根>/logs/dsh-extra-plan/extra-plan-usage-ledger.jsonl。
  const sandboxPolicy = serviceGetUncaught(host, SERVICES.sandboxPolicy)
  const { isChild, isPlannerChild, isReviewerChild, toolSchemasOf, childBaseline } = createAgentRuntime({
    getAgents: () => serviceGetUncaught(host, SERVICES.agents),
    sandboxPolicy,
    warn: (...args) => console.warn(...args),
  })


  // ── planner / 非 planner 模型单点解析（工厂实例；缓存 per-apply） ──
  // 见 lib/model-routing.js：plannerModelCache / otherAgentModelCache 每次 apply 各新建一份
  // WeakMap（绝不提升为模块全局）；llm/agents/诊断路径按惰性 getter 取用。
  const { resolvePlannerEntry, resolveOtherAgentEntry, resolveReviewerEntry } = createModelRouting({
    getPlannerModel: (agent) => plannerModel(agent),
    getOtherAgentModel: (agent) => otherAgentModel(agent),
    getCrossProviderPlannerModel: (agent) => crossProviderPlannerModel(agent),
    getModelProbeTimeoutSeconds: modelProbeTimeoutSeconds,
    getLlm: () => serviceGetUncaught(host, SERVICES.llm),
    getAgents: () => serviceGetUncaught(host, SERVICES.agents),
    getDiagPath: (agent) => prepareDiagnosticPath(host, agent, diagPath),
  })

  // ── C=1 创造模式的官方 skill 面 ────────────────────────────────────────────
  // skill 只能静态注册：agentPresets.resolve('cordis') 只返回 {id[,broken]}、恒无 path
  // → 经它取 shipped 预设目录再 skills.register 两个 SKILL.md 会静默失效（预设挂载成功但 skill 永远不注册）。
  // 现取径 = 静态注册：预设 skill-filesystem 行的 config.bundledSkillDir 指向
  // @deepseek-ai/dsh-agent-preset 包内 skills/（见 agent.cordis.yml），三个 SKILL.md 随
  // skill-filesystem 行进入本预设组合；bundledSkillDir 经 trustedHost/node:fs 读取，watch: false；
  // creativeMode=false 由 assembly-presentation 的 CREATIVE_SKILL_NAMES 在
  // catalog 投影里隐藏（只去掉名字可见性：skill 仍注册，按名调用依旧可加载，不等于真隔离）。

  // 每次 apply 仍独立创建 agent runtime 工厂与模型缓存；childBaseline 按角色落定宿主模式，sandboxPolicy 仅复核当前 child 显式 override 的幂等性。
  // 唯独派发通知表经 dispatchNoticeBusOf(host) 注入的是进程级共享 Map（跨 preset 实例可见）。

  // save_plan/save_probe 的合同、校验、渲染与单次落盘由 lib 工厂提供；此处仅保留注册与生命周期接线。
  const dispatchNotices = dispatchNoticeBusOf(host)
  const runtimeLifecycle = createRuntimeLifecycle({
    defineSavePlan, defineSaveProbe, defineEditPlanDraft, isSubagentChild, isPlannerChild, toolSchemasOf,
    dispatchNotices,
    isBootstrapPhase,
    isAnchoredBootstrapPhase: (agent) => isAnchoredContextGate(agent),
    schemasHasWriteTools, isRunCodeSubCall, runCodeDispatchCapText,
  })
  const {
    // save 三工具的相位名字集刷新由 applyToolSubset 统一承担：本文件只经它分派。
    applyToolSubset,
    lastSessionAnchors, pollGuardCounters,
    subCallCounters, toolJobsNoticesConsumed,
    recordRunCodeDeny, takeRunCodeDenyRecords, recordProbeClaim,
  } = runtimeLifecycle
  const noteRunCodeSubCall = (agent, sessionId, rid) => runtimeLifecycle.noteRunCodeSubCall(sessionId, rid, exploreBudget(agent))
  const consumeToolJobsNotice = (agent, message) => {
    const session = agent !== null && typeof agent === 'object' && !Array.isArray(agent) ? agent.session : undefined
    const header = session !== null && typeof session === 'object' && !Array.isArray(session) ? session.header : undefined
    const sessionId = header !== null && typeof header === 'object' && !Array.isArray(header) ? header.id : undefined
    if (typeof sessionId !== 'string' || sessionId === '') return false
    if (message === null || typeof message !== 'object' || Array.isArray(message)) return false
    if (typeof message.id !== 'string' || message.id.trim() === '') return false
    const source = message.source
    if (source === null || typeof source !== 'object' || Array.isArray(source)) return false
    if (source.kind !== 'tool-jobs' || source.form !== 'notice') return false
    if (!Array.isArray(message.content)) return false
    let noticeText = ''
    for (const block of message.content) {
      if (block !== null && typeof block === 'object' && !Array.isArray(block) && block.type === 'text' && typeof block.text === 'string') {
        noticeText = block.text
        break
      }
    }
    if (!/background job \S+/.test(noticeText)) return false
    const noticeId = message.id
    let consumed = toolJobsNoticesConsumed.get(sessionId)
    if (consumed !== undefined && consumed.has(noticeId)) return false
    if (consumed === undefined) {
      consumed = new Set()
      toolJobsNoticesConsumed.set(sessionId, consumed)
    }
    pollGuardCounters.delete(sessionId)
    consumed.add(noticeId)
    return true
  }
  host.on('agent/inbox/claimed', (payload) => {
    consumeToolJobsNotice(payload?.agent, payload?.message)
  })
  // ── 闸门工具 extra_plan_gate 的接线（1b）──────────────────────────────
  // 选项文案由预设词表生成（gateRuntime.words），模型不再手写 ask_user_question 的选项；
  // 提问通道落在宿主 userQuestions 服务上（与官方 ask_user_question 同一入口），
  // 服务侧 assertLiveRoot 对子代理回 DELEGATED_CALLER，与本文件 pre-execute 硬拒同口径。
  // 两级探测（agent 作用域 → apply 级 ctx）下沉到 lib/host/services.js 的 userQuestionsOf。
  // 闸门提问通道：id 缺失时由本层补齐稳定 id（1a 的提问模板只给 header/question/options，
  // 宿主答案按 id 回填）；不传 wait＝不绑定某个 tool call 卡片的无限等待，工具结果照常回填。
  async function askGateUser(request) {
    const source = request !== null && typeof request === 'object' && !Array.isArray(request) ? request : {}
    const agent = source.agent
    const service = userQuestionsOf(agent, host)
    if (service === undefined) {
      const missing = new Error('extra-plan: userQuestions 服务不可用，extra_plan_gate 无法向用户提问')
      missing.code = 'NO_PROVIDER'
      throw missing
    }
    const questions = Array.isArray(source.questions) ? source.questions : []
    const normalized = questions.map((question, index) => {
      const item = question !== null && typeof question === 'object' && !Array.isArray(question) ? question : {}
      const id = typeof item.id === 'string' && item.id !== '' ? item.id : 'extra_plan_gate_' + index
      return { ...item, id }
    })
    const askRequest = { questions: normalized }
    if (agent !== undefined && agent !== null) askRequest.agent = agent
    if (source.signal !== undefined) askRequest.signal = source.signal
    return await service.ask(askRequest)
  }
  // 闸门工具前置状态读取：每次 execute 现场取该 agent 会话的最新事件快照求三字段状态（route/purpose/clarified），供 purpose 分支在弹卡前做路线校验。
  const gateToolFactories = createGateToolFactories({ gateRuntime, ask: askGateUser, getState: (agent) => deriveFlowState(sessionEvents(agent !== undefined && agent !== null ? agent.session : undefined), gateRuntime) })
  // ── 4 个工具：inherited 注册（自建 subset 在插件根 ctx include 一次 + 每 agent 名字集）──────────────
  // 宿主 register(tool) 只带 1 参：自建 subset 在插件根 ctx include 一次 + 每个 agent 只 set 名字集，
  // 名字集由 runtimeLifecycle.toolNamesFor 按相位与角色产出。
  // 硬约束：include 必须落在这里（apply 顶层、插件根 ctx）。宿主把 include 条目记入调用 scope 自己的
  // includes，而 visible() 对 own 条目不过 admits 过滤——在 agent.ctx 内 include，该 agent 的 restrict
  // 对自己就失效（这正是旧 restrict 方案压不住这 4 个工具的原因）。
  // 四个定义只在 apply 期各注册一次，不随 agent 数量重复注册（helper 返回 false 即定义构造失败）。
  const registerInheritedToolDefinitions = (subset) => {
    try {
      subset.register(defineSavePlan())
      subset.register(defineSaveProbe())
      subset.register(defineEditPlanDraft())
      // defineGateTool(agent) 的 agent 形参只作注册锚点、函数体内未读（词表/ask/getState 已在工厂创建时绑定），故传 undefined。
      subset.register(gateToolFactories.defineGateTool(undefined))
      return true
    } catch (error) {
      console.warn('extra-plan: inherited tool subset definitions failed: ' + (error instanceof Error ? error.message : String(error)))
      return false
    }
  }
  const toolSubset = createToolSubset()
  const toolSubsetDefinitionsReady = registerInheritedToolDefinitions(toolSubset)
  // include 必须在这一行完成：apply 函数体内（不在任何 agent 回调内）、经 host port 落到插件根 ctx（服务取用一律经 host port：port.get('tools') 即根 ctx 的 tools）、每个 apply 恰一次。
  const includedToolSubset = toolSubsetDefinitionsReady
    ? includeRegistry(host, toolSubset)
    : { ok: false, reason: 'definitions-failed', value: undefined, error: null }
  if (toolSubsetDefinitionsReady && !includedToolSubset.ok) {
    // 诊断分支：如实记录失败原因后继续，不阻断 apply（名字集刷新照常执行，宿主侧工具面缺这 4 个工具）。
    const detail = includedToolSubset.reason === 'threw' && includedToolSubset.error instanceof Error ? includedToolSubset.error.message : includedToolSubset.reason
    console.warn('extra-plan: tools.include failed (' + detail + ')')
  }
  // 1) agent/created：子代理基线（角色 + 固定宿主模式）；规划子代理与主会话注册 save_plan/edit_plan_draft
  //    （主会话侧任意路由态放行：受限规划工件，判定在 mainGateReason 兜底）；主会话与探查子代理
  //    注册 save_probe（scoped；创建监听与 pre-step 互补兜底）。
  // HK1（事件与状态模型）：agent/created 升为 serial——
  // 监听器被宿主 await，任何抛出都会让会话创建失败。故整块必须吞错：内部异常只
  // console.warn 留痕，绝不放任传播（gateRuntime 已在 apply 期求值，此处不再抛）。
  // 宿主禁止在 agent/request 改 provider/model/reasoningEffort，
  // 改在创建期用 agent.model.select 完成（agent/created 为 serial 且被宿主 await，
  // 早于首个 step 的 selection 捕获）。非取消的解析失败只留痕，由请求阶段按原合同处理。
  const childStartupRoutes = new WeakMap()

  function selectChildModelOnCreate(agent, signal) {
    if (!isSubagentChild(agent)) return
    return resolveCachedRoute(childStartupRoutes, agent, signal, () => resolveChildModelOnCreate(agent, signal))
  }

  // 派发通知登记（仅 startup 模型解析路径调用）：按（主会话 sessionId → 子会话 sessionId）暂存一条待通知。
  // 登记失败只留痕，不影响子代理创建；真正的注入由主会话下一次 pre-step 完成。
  function recordDispatchNotice(agent, provider, model, effort) {
    try {
      const header = agent !== undefined && agent !== null && agent.session !== undefined && agent.session !== null ? agent.session.header : undefined
      const parentSession = header !== undefined && header !== null ? header.parentSession : undefined
      const sessionId = header !== undefined && header !== null ? header.id : undefined
      if (typeof parentSession !== 'string' || parentSession === '') {
        console.warn('extra-plan: 子代理派发通知登记跳过（缺少 parentSession）')
        return
      }
      if (typeof sessionId !== 'string' || sessionId === '') {
        console.warn('extra-plan: 子代理派发通知登记跳过（缺少子会话 session_id）')
        return
      }
      let notices = runtimeLifecycle.dispatchNotices.get(parentSession)
      if (notices === undefined) {
        notices = new Map()
        runtimeLifecycle.dispatchNotices.set(parentSession, notices)
      }
      notices.set(sessionId, {
        role: dispatchNoticeRoleOf(agent),
        sessionId,
        provider: typeof provider === 'string' ? provider : '',
        model: typeof model === 'string' ? model : '',
        effort: typeof effort === 'string' ? effort : '',
      })
    } catch (error) {
      console.warn('extra-plan: 子代理派发通知登记失败（不阻断会话创建）：' + (error instanceof Error ? error.message : String(error)))
    }
  }

  async function resolveChildModelOnCreate(agent, signal) {
    throwIfRouteAborted(signal)
    const startupRoute = {}
    try {
      const planner = isPlannerChild(agent)
      const reviewerRoute = isReviewerChild(agent) && reviewerUsesPlannerModel(agent)
      const crossProvider = crossProviderPlannerModel(agent)
      // 父会话当前路由与力度：显式判定与 effort 来源都取它（宿主 resolveChildAgentOptions
      // 已把父 provider/model/effort 合成进 agent.options）。
      let parentConfig = null
      let currentParentSelection = null
      try {
        const parentId = agent.session !== undefined && agent.session !== null && agent.session.header !== undefined && agent.session.header !== null
          ? agent.session.header.parentSession
          : undefined
        const agentsService = serviceGetUncaught(host, SERVICES.agents)
        const parent = parentId !== undefined && agentsService !== undefined && agentsService !== null ? agentsService.get(parentId) : undefined
        const header = parent !== undefined && parent.session !== undefined && typeof parent.session.requestHeader === 'function' ? parent.session.requestHeader() : undefined
        const pcfg = header !== undefined && header !== null && header.config !== undefined && header.config !== null ? header.config : null
        if (pcfg !== null) parentConfig = pcfg
        if (!crossProvider) currentParentSelection = readMainModelSelection(parent)
      } catch (error) {
        parentConfig = null
      }
      // 显式路由优先：与 isExplicitRoute 判据一致（options 与父路由不同即显式），
      // 显式时不 select、不探目录，保持「显式选择不被覆盖」。
      // 单 provider 的继承选项来自父选择态，包括比最近请求头更新的 pending 路由。
      const explicitBaseline = currentParentSelection ?? parentConfig
      if ((!planner || !crossProvider) && explicitBaseline !== null) {
        const optProvider = agent.options !== undefined && agent.options !== null && typeof agent.options.provider === 'string' ? agent.options.provider : ''
        const optModel = agent.options !== undefined && agent.options !== null && typeof agent.options.model === 'string' ? agent.options.model : ''
        if (isExplicitRoute(optProvider, optModel, explicitBaseline.provider, explicitBaseline.model)) {
          // 显式路由不 select：按 options 力度登记，空串回落父会话力度（与实际生效力度同口径）。
          const explicitEffort = agent.options !== undefined && agent.options !== null && typeof agent.options.reasoningEffort === 'string' ? agent.options.reasoningEffort : ''
          const registeredEffort = explicitEffort !== '' ? explicitEffort : (typeof explicitBaseline.reasoningEffort === 'string' ? explicitBaseline.reasoningEffort : '')
          recordDispatchNotice(agent, optProvider, optModel, registeredEffort)
          return
        }
      }
      // probe 判定改用角色预设身份：创建期 toolSchemasOf 可能尚未就绪。
      const presetOfAgent = agent.session !== undefined && agent.session !== null && agent.session.header !== undefined && agent.session.header !== null
        ? agent.session.header.agentPreset
        : undefined
      const probe = presetOfAgent === PROBER_PRESET_ID
      // strict 使用原 effectiveEffort；单 provider 在路由内以主会话组合逐项补空。
      const optionEffort = agent.options !== undefined && agent.options !== null && typeof agent.options.reasoningEffort === 'string' ? agent.options.reasoningEffort : ''
      const parentEffort = parentConfig !== null && typeof parentConfig.reasoningEffort === 'string' ? parentConfig.reasoningEffort : ''
      const selectedEffort = optionEffort !== '' ? optionEffort : parentEffort
      // 角色力度：planner 与「模型跟规划者」的 reviewer 取规划者力度，其余子代理取其他代理力度；空串回落原 selectedEffort。
      const roleEffort = planner || reviewerRoute ? plannerReasoningEffort(agent) : otherAgentReasoningEffort(agent)
      const effectiveEffort = roleEffort !== '' ? roleEffort : selectedEffort
      let entry
      try {
        if (planner) entry = await resolvePlannerEntry(agent, signal, effectiveEffort, roleEffort, crossProvider)
        else if (reviewerRoute) entry = await resolveReviewerEntry(agent, signal, effectiveEffort, roleEffort, crossProvider)
        else entry = await resolveOtherAgentEntry(agent, signal, probe, effectiveEffort, roleEffort, crossProvider)
      } catch (error) {
        throwIfRouteAborted(signal)
        startupRoute.failure = error
        throw error
      }
      if (entry === null || entry === undefined) return startupRoute
      startupRoute.maxTokens = entry.maxTokens
      const provider = typeof entry.provider === 'string' ? entry.provider : ''
      const model = typeof entry.model === 'string' ? entry.model : ''
      if (provider === '' || model === '') return startupRoute
      const selection = { provider, model }
      const effort = Object.hasOwn(entry, 'reasoningEffort') ? entry.reasoningEffort : effectiveEffort
      if (typeof effort === 'string' && effort !== '') selection.reasoningEffort = effort
      throwIfRouteAborted(signal)
      agent.model.select(selection)
      recordDispatchNotice(agent, provider, model, effort)
    } catch (error) {
      throwIfRouteAborted(signal)
      console.warn('extra-plan: agent/created 模型选择失败（不阻断会话创建）：' + (error instanceof Error ? error.message : String(error)))
    }
    return startupRoute
  }

  // 宿主装配期以 provider 并集覆盖 waterfall 返回的 tools，返回 tools 无结构效果，
  // 故引导期工具面收窄只走 ctx.tools.restrict 通道（返回 disposer，首个 tool/call 后释放）。
  // allow = 配置集 ∩ 可收窄名（names(scope).restrictable 优先、取数面兜底）；PTC 折叠与只读 child 一律不 arm。
  // C=0 工具面裁剪（hideCordis）：cordis 展示工具的可见性同样只走 agent 作用域 restrict 通道（{ deny }）。
  // deny 只列这一名：run_code 是保留传输名，restrict 会整次抛错；宿主只注册 cordis_inspect（list 语义 = query 省略）。
  // 两条裁剪通路（引导期 allow 收窄、C=0 deny 裁剪）共用单一存储与单一 arm/release：restrict 的唯一调用点
  // 在 armToolRestriction 内，filter 只允许 { allow: [...] } 或 { deny: [...] } 并原样透传（不改写名单内容）。
  // 全路径诊断落盘 <数据根>/logs/dsh-extra-plan/extra-plan-anchored.jsonl（source 区分裁剪通路、filter 落原值）。
  const CORDIS_PRESENTATION_DENY = ['cordis_inspect']
  const ANCHORED_BOOTSTRAP_SOURCE = 'anchored-bootstrap'
  const CORDIS_PRESENTATION_SOURCE = 'cordis-presentation'
  const WAIT_AGENT_SOURCE = 'wait-agent'
  const WAIT_AGENT_TOOL_NAME = 'wait_agent'
  // 单一存储：agent → (source → { disposer, filter })；同 agent 同 source 已 arm 即幂等返回。
  const toolRestrictions = new WeakMap()
  const pendingPresetRestrictionArm = new WeakSet()
  const anchoredDiagState = new WeakMap()
  // 工具面收编：tools 服务取数、可收窄名快照、注册与 restrict 取用一律经 lib/host/tools.js，
  // 本文件不再出现 register/view/restrict 方法名。取数口径与 lib/host/tools.js 一致：
  // 服务取不到、get 不存在或 get 抛错一律折叠为「不可用」，绝不因此抛出。
  // 可收窄名快照：names(scope).restrictable 是 restrict 前的可收窄名集合（宿主 names 语义）；
  // 取不到时返回 null，由调用方按「名单无法校验」处理（restrict 对未知名整次抛错）。
  function restrictableSnapshotOf(agent) {
    const names = restrictableNamesOf(agent)
    return names === null ? null : [...names].sort()
  }
  // 单一存储的事务式入口：取 agent 的 source→{ disposer, filter } 槽位，缺失即建。
  function toolRestrictionSlotOf(agent) {
    let slot = toolRestrictions.get(agent)
    if (slot === undefined) {
      slot = new Map()
      toolRestrictions.set(agent, slot)
    }
    return slot
  }
  // 两条通路共用的诊断出口（arm/release 唯一状态点）：自带 try/catch 吞错（诊断失败不得影响主流程）；
  // 每个 agent/source 只保留最近 arm/release/skip 快照，仅 arm-failed/release-failed 即时落盘；
  // source 区分裁剪通路、filter 落 allow/deny 原值（前置判据不成立时无 filter，落 null）。
  function anchoredDiagStateOf(agent) {
    let state = anchoredDiagState.get(agent)
    if (state === undefined) {
      state = {
        first: false,
        later: false,
        restrictions: {
          [ANCHORED_BOOTSTRAP_SOURCE]: { arm: null, release: null, skip: null },
          [CORDIS_PRESENTATION_SOURCE]: { arm: null, release: null, skip: null },
          [WAIT_AGENT_SOURCE]: { arm: null, release: null, skip: null },
        },
      }
      anchoredDiagState.set(agent, state)
    }
    return state
  }

  function toolRestrictionDiag(agent, source, event, filter, trigger, detail) {
    try {
      const state = anchoredDiagStateOf(agent)
      const triggerText = typeof trigger === 'string' && trigger !== '' ? trigger : 'unknown'
      const sourceText = typeof source === 'string' ? source : 'unknown'
      const snapshot = {
        event,
        source: sourceText,
        filter: filter !== undefined ? filter : null,
        trigger: triggerText,
        ...(detail !== undefined && detail !== null ? detail : {}),
      }
      const sourceState = state.restrictions[sourceText]
      if (sourceState !== undefined) {
        const eventText = String(event)
        if (eventText.startsWith('arm-')) sourceState.arm = snapshot
        else if (eventText.startsWith('release-')) sourceState.release = snapshot
        else if (eventText.startsWith('skip-')) sourceState.skip = snapshot
      }
      if (event !== 'arm-failed' && event !== 'release-failed') return
      appendDiagnostic(host, agent, 'extra-plan-anchored.jsonl', {
        ts: new Date().toISOString(),
        sessionId: typeof agent?.session?.header?.id === 'string' ? agent.session.header.id : '',
        event,
        source: sourceText,
        filter: filter !== undefined ? filter : null,
        trigger: triggerText,
        ...(detail !== undefined && detail !== null ? detail : {}),
      })
    } catch (error) {
    }
  }

  function restrictionsSnapshotOf(agent, state) {
    const active = toolRestrictions.get(agent)
    const snapshot = {}
    for (const source of [ANCHORED_BOOTSTRAP_SOURCE, CORDIS_PRESENTATION_SOURCE, WAIT_AGENT_SOURCE]) {
      const entry = active !== undefined ? active.get(source) : undefined
      const latest = state.restrictions[source]
      snapshot[source] = {
        active: entry !== undefined ? entry.filter : null,
        arm: latest !== undefined ? latest.arm : null,
        release: latest !== undefined ? latest.release : null,
        skip: latest !== undefined ? latest.skip : null,
      }
    }
    return snapshot
  }
  // 引导期 allow = 配置集 ∩ 可收窄名（names(scope).restrictable 优先、取数面兜底）；
  // 两者都不可用或交集为空时返回空数组，调用方不 arm 并落诊断（不回落配置集：
  // 配置集默认含 win32 上并不存在的 bash，restrict 对未知名整次抛错）。
  // 引导期 allow 仅由 bootstrapShellTools 与 bootstrapCommonTools 组成，不再补齐
  // extra_plan_gate；闸门工具在首个 tool/call 后自然可见。
  function anchoredAllowNamesOf(agent) {
    // 可收窄名快照经 lib/host/tools.js 取用；取不到（names 缺失或 restrictable 非 Set）时退回取数面兜底。
    let names = restrictableNamesOf(agent)
    if (names === null) {
      const schemas = toolSchemasOf(agent)
      if (Array.isArray(schemas)) {
        const schemaNames = new Set()
        for (const schema of schemas) {
          if (schema !== null && typeof schema === 'object' && typeof schema.name === 'string') schemaNames.add(schema.name)
        }
        names = schemaNames
      }
    }
    if (names === null) return []
    const allow = []
    for (const name of [...bootstrapShellTools, ...bootstrapCommonTools]) {
      if (!names.has(name)) continue
      if (!allow.includes(name)) allow.push(name)
    }
    return allow
  }
  // 通用 arm：restrict 的唯一调用点，filter 名单校验、幂等与诊断集中于此。
  // filter 只允许 { allow: [...] } 或 { deny: [...] }，原样透传给 restrict（不改写名单内容）；
  // skip 表示前置判据不成立（只落诊断、不 arm），诊断事件恒带 source 与 filter（无 filter 时落 null）。
  function armToolRestriction(agent, { source, filter, trigger, skip }) {
    const allowOf = filter !== null && typeof filter === 'object' && Array.isArray(filter.allow) ? filter.allow : null
    const denyOf = filter !== null && typeof filter === 'object' && Array.isArray(filter.deny) ? filter.deny : null
    if (skip !== undefined && skip !== null) {
      toolRestrictionDiag(agent, source, skip.event, filter, trigger, skip.detail)
      return
    }
    if (allowOf === null && denyOf === null) {
      console.warn('extra-plan: 工具面裁剪跳过（' + source + '）：filter 形态非法，只允许 { allow } 或 { deny }')
      toolRestrictionDiag(agent, source, 'arm-failed', filter, trigger, { reason: 'invalid-filter' })
      return
    }
    const filterFields = allowOf !== null ? { allow: allowOf } : { deny: denyOf }
    const wanted = allowOf !== null ? allowOf : denyOf
    const slot = toolRestrictionSlotOf(agent)
    if (slot.has(source)) {
      toolRestrictionDiag(agent, source, 'skip-already-armed', filter, trigger, {})
      return
    }
    if (!hasToolsMethod(agent, TOOLS_METHODS.restrict)) {
      toolRestrictionDiag(agent, source, 'skip-no-restrict', filter, trigger, {})
      return
    }
    if (wanted.length === 0) {
      toolRestrictionDiag(agent, source, 'arm-failed', filter, trigger, { ...filterFields, reason: 'empty-filter' })
      return
    }
    const restrictable = restrictableNamesOf(agent)
    const restrictableSnapshot = restrictable === null ? null : [...restrictable].sort()
    // 缺名校验（restrict 对未知名整次抛错）：allow 名单已由调用方按可收窄名求交，取不到快照时沿用
    // 原行为继续尝试；deny 是固定平台名，取不到快照即无法确认存在，必须跳过。
    const missing = restrictable === null
      ? (allowOf !== null ? [] : [...wanted])
      : wanted.filter((name) => !restrictable.has(name))
    if (missing.length > 0) {
      console.warn('extra-plan: 工具面裁剪跳过（' + source + '）：可收窄名缺 ' + missing.join(', '))
      toolRestrictionDiag(agent, source, 'arm-failed', filter, trigger, { ...filterFields, reason: 'missing-restrictable-names', missing, restrictable: restrictableSnapshot })
      return
    }
    try {
      const disposer = restrictTools(agent, filter)
      if (typeof disposer === 'function') {
        slot.set(source, { disposer, filter })
        toolRestrictionDiag(agent, source, 'arm-ok', filter, trigger, { ...filterFields, restrictable: restrictableSnapshot })
      } else {
        toolRestrictionDiag(agent, source, 'arm-failed', filter, trigger, { ...filterFields, restrictable: restrictableSnapshot, message: 'restrict returned non-function disposer' })
      }
    } catch (error) {
      console.warn('extra-plan: 工具面裁剪失败（不影响会话创建）：' + (error instanceof Error ? error.message : String(error)))
      toolRestrictionDiag(agent, source, 'arm-failed', filter, trigger, { ...filterFields, restrictable: restrictableSnapshot, message: error instanceof Error ? error.message : String(error) })
    }
  }
  // 通用 release：只调 disposer() 再删该项（宿主对空 filter 整次抛错，故不做任何空 filter 调用）；
  // release-ok 诊断落被释放项的 filter 原值。
  function releaseToolRestriction(agent, source) {
    const slot = toolRestrictions.get(agent)
    const entry = slot !== undefined ? slot.get(source) : undefined
    if (entry === undefined) return
    slot.delete(source)
    if (slot.size === 0) toolRestrictions.delete(agent)
    try {
      entry.disposer()
      toolRestrictionDiag(agent, source, 'release-ok', entry.filter, 'release', {})
    } catch (error) {
      console.warn('extra-plan: 工具面裁剪释放失败（不影响会话）：' + (error instanceof Error ? error.message : String(error)))
      toolRestrictionDiag(agent, source, 'release-failed', entry.filter, 'release', { message: error instanceof Error ? error.message : String(error) })
    }
  }
  // 引导期收窄适配：只算 filter（allow = 配置集 ∩ 可收窄名）与「不该 arm」的判据，restrict 与诊断统一交通用 arm。
  // 判据求值异常按 arm-failed 落盘并跳过，保持「收窄失败不影响会话创建」的既有语义。
  function anchoredBootstrapArmOptionsOf(agent, trigger) {
    const source = ANCHORED_BOOTSTRAP_SOURCE
    try {
      if (!bootstrapOn(agent)) return { source, trigger, filter: null, skip: { event: 'skip-bootstrap-off', detail: {} } }
      // 只在仍处引导期时 arm：resume 后已过首个 tool/call 的会话不再收窄。
      if (!isBootstrapPhase(agent)) return { source, trigger, filter: null, skip: { event: 'skip-phase', detail: {} } }
      if (isChild(agent) && !isPlannerChild(agent)) return { source, trigger, filter: null, skip: { event: 'skip-child', detail: {} } }
      // 只在真实宿主 Session 上 arm：真实 Session 提供 append（事件落盘能力），
      // 静态契约/工具面夹具不提供该能力，因此不会被运行期收窄污染（路线 A）。
      const session = agent.session
      if (session === undefined || session === null || typeof session.append !== 'function') {
        return { source, trigger, filter: null, skip: { event: 'skip-no-session-append', detail: {} } }
      }
      // PTC 部署跳过：工具面折叠为仅 run_code 时收窄会砍掉嵌套绑定。
      const armSchemas = toolSchemasOf(agent)
      if (catalogIsCollapsed(armSchemas)) {
        return { source, trigger, filter: null, skip: { event: 'skip-ptc-collapsed', detail: { reason: 'schemas collapsed to run_code' } } }
      }
      const allow = anchoredAllowNamesOf(agent)
      if (allow.length === 0) {
        return {
          source,
          trigger,
          filter: { allow },
          skip: {
            event: 'skip-empty-allow',
            detail: {
              restrictable: restrictableSnapshotOf(agent),
              schemasNames: Array.isArray(armSchemas) ? armSchemas.filter((s) => s !== null && typeof s === 'object' && typeof s.name === 'string').map((s) => s.name) : null,
              configured: [...bootstrapShellTools, ...bootstrapCommonTools],
            },
          },
        }
      }
      return { source, trigger, filter: { allow } }
    } catch (error) {
      console.warn('extra-plan: 引导期工具面收窄失败（不影响会话创建）：' + (error instanceof Error ? error.message : String(error)))
      return { source, trigger, filter: null, skip: { event: 'arm-failed', detail: { message: error instanceof Error ? error.message : String(error) } } }
    }
  }
  function armAnchoredToolRestriction(agent, source) {
    armToolRestriction(agent, anchoredBootstrapArmOptionsOf(agent, source))
  }
  function releaseAnchoredToolRestriction(agent) {
    releaseToolRestriction(agent, ANCHORED_BOOTSTRAP_SOURCE)
  }
  // C=0 工具面裁剪适配：判据只用 !creativeModeOn(agent)，不掺 bootstrapOn/相位——与引导期 allow
  // 白名单是两条独立通路，掺相位会互相撤销（同 agent 同 source 只 arm 一次）；只算 filter 后交通用 arm。
  // C=1 不裁剪且不落诊断（与原行为一致）。
  function armCordisPresentationRestriction(agent, source) {
    if (creativeModeOn(agent)) return
    armToolRestriction(agent, { source: CORDIS_PRESENTATION_SOURCE, trigger: source, filter: { deny: [...CORDIS_PRESENTATION_DENY] } })
  }
  // 释放只调通用 release（内部只调 disposer() 再删项）：宿主空 filter 会整次抛错，故不做任何空 filter 调用。
  function releaseCordisPresentationRestriction(agent) {
    releaseToolRestriction(agent, CORDIS_PRESENTATION_SOURCE)
  }
  // 永久收窄当前 Agent 的注册表视图；不撤掉控制包或影响子代理完成通知。
  function armWaitAgentRestriction(agent, trigger) {
    if (!restrictableNamesOf(agent)?.has(WAIT_AGENT_TOOL_NAME)) return
    armToolRestriction(agent, { source: WAIT_AGENT_SOURCE, trigger, filter: { deny: [WAIT_AGENT_TOOL_NAME] } })
  }

  function armPresetToolRestrictions(agent, trigger) {
    armAnchoredToolRestriction(agent, trigger)
    armCordisPresentationRestriction(agent, trigger)
    armWaitAgentRestriction(agent, trigger)
  }

  // 已提交的切换只重绑预设父层，Agent 自己的 restrict 仍在。各 apply 只撤自己的句柄；
  // 即使预设 ID 不变，只要宿主确有重新装配并提交，也是同样的交接。该事件 emit 首参是 sessionId 字符串、无作用域载体，过滤为空，作用域内监听本来就能收到，故不加 global 选项。
  host.on('agent-preset/selected', (sessionId, preset) => {
    if (typeof sessionId !== 'string' || sessionId === '' || typeof preset !== 'string' || preset === '') return
    try {
      const agent = serviceGetUncaught(host, SERVICES.agents)?.get(sessionId)
      const session = agent?.session
      const header = session?.header
      if (agent?.status !== 'idle' || header?.id !== sessionId || header.isSeeded === true || header.parentSession
        || (header.origin !== undefined && header.origin !== 'main') || typeof session.snapshotEvents !== 'function') return
      const events = sessionEvents(session)
      if (events.some((event) => event?.type === 'turn/start') || isSubagentChild(agent, events)) return
      // 只处理这个驻留对象日志中最新的提交；忽略失效通知或尚未发布的 Agent。
      if (events.findLast((event) => event?.type === 'agent-preset/selected')?.data?.agentPreset !== preset) return
      pendingPresetRestrictionArm.delete(agent)
      releaseAnchoredToolRestriction(agent)
      releaseCordisPresentationRestriction(agent)
      releaseToolRestriction(agent, WAIT_AGENT_SOURCE)
      if (preset === 'extra-plan' || preset === PLANNER_PRESET_ID || preset === EXECUTOR_PRESET_ID
        || preset === REVIEWER_PRESET_ID || preset === PROBER_PRESET_ID) pendingPresetRestrictionArm.add(agent)
    } catch (error) {
      console.warn('extra-plan: 切换预设时清理工具限制失败：' + (error instanceof Error ? error.message : String(error)))
    }
  })

  // 必须按 Agent 当前作用域分发（不要 global）。running 同步发出后宿主才捕获首轮工具快照；
  // pre-step 已太晚，且不应重发 agent/created 或重跑创建期路由、沙箱等副作用。
  host.on('agent/status', (payload) => {
    const agent = payload?.agent
    if (payload?.status !== 'running' || !pendingPresetRestrictionArm.delete(agent)) return
    try {
      applyToolSubset(agent, toolSubset)
      armPresetToolRestrictions(agent, 'preset-first-running')
    } catch (error) {
      console.warn('extra-plan: 首轮前恢复预设工具限制失败：' + (error instanceof Error ? error.message : String(error)))
    }
  })

  host.on('agent/created', async (payload) => {
    const agent = payload !== undefined && payload !== null ? payload.agent : undefined
    if (agent === undefined) return
    try {
      childBaseline(agent)
      // 相位名字集刷新点：save 三工具与 extra_plan_gate 都随名字集下发（不再有 per-agent 注册）。
      applyToolSubset(agent, toolSubset)
    } catch (error) {
      console.warn('extra-plan: agent/created 初始化失败（不阻断会话创建）：' + (error instanceof Error ? error.message : String(error)))
    }
    // 注册/基线失败独立处理；创建期路由取消交还宿主，不继续初始化。
    if (payload.source === 'startup') await selectChildModelOnCreate(agent, payload.signal)
    else if (payload.source === 'resume' && isSubagentChild(agent)) {
      try {
        const events = sessionEvents(agent.session)
        for (let i = events.length - 1; i >= 0; i -= 1) {
          const event = events[i]
          if (event.type === 'request/header' || event.type === 'model/selection') break
          if (event.type !== 'turn/end' || event.data?.reason?.kind !== 'error') continue
          const error = event.data.reason.error
          const message = typeof error === 'string' ? error : error?.message
          if (message === PLANNER_BLOCKED_REASON || message === NON_PLANNER_BLOCKED_REASON) {
            childStartupRoutes.set(agent, { promise: Promise.resolve({ failure: new Error(message) }) })
            break
          }
        }
      } catch {}
    }
    armPresetToolRestrictions(agent, 'agent-created')
  })

  // 2) pre-step：消息投影；规划子代理初始任务与
  // 续轮转达机械拼接 plannerPromptSuffix（「任务要求 + 空行 + 配置文本」——宿主
  // exec.arguments 与消息对象均 deepFreeze，拼接走 pre-step 消息替换通道，
  // 与 agent-instructions 基线注入同通道）。
  // C=0：隐藏集合为 dsh-doc——该名来自宿主物理装载的 skill，整条投影到模型可见 catalog，不再维护隐藏名并集。
  // （换通道后旧 customSkillDirs 走 ctx.fs 扫 asar 会抛错；不再靠「不注册」），
  // 一律从模型可见 catalog 隐藏——只影响名字可见性，skill 仍注册、按名调用仍可加载。
  // C=1：首轮暂隐已由 filterBootstrapContextDecision 在 gated 为 true 时整条剔除 skill-catalog 消息承担；本函数只保留 C=0 全量隐藏分支。
  function shouldHideCreativeCatalog(agent) {
    return !creativeModeOn(agent)
  }

  // 引导收尾交接：只登记经既有 gated 确认仍在 F 的本 apply Session→Agent。
  // step/end 已提交并广播后，用真实快照确认进入 L，先移除登记，再只为下一步刷新工具注册视图；
  // 本步已捕获的 ToolStep 不重发。刷新失败只告警，不向宿主抛出。
  const anchoredStepEndAgents = new WeakMap()
  let anchoredStepEndSubscribed = false
  function subscribeAnchoredStepEnd() {
    if (anchoredStepEndSubscribed) return
    onCommittedStepEnd(host, (session) => {
      const agent = anchoredStepEndAgents.get(session)
      if (agent === undefined || agent.session !== session) return
      try {
        const events = sessionEvents(session)
        if (isBootstrapPhase(agent, events)) return
        anchoredStepEndAgents.delete(session)
        releaseAnchoredToolRestriction(agent)
        applyToolSubset(agent, toolSubset)
      } catch (error) {
        console.warn('extra-plan: step/end 引导工具面刷新失败（不阻断宿主）：' + (error instanceof Error ? error.message : String(error)))
      }
    })
    anchoredStepEndSubscribed = true
  }
  // agent/pre-step 消息投影：prepend 让本处理在 tool-skill/agent-instructions 等内层完成后
  // 收到最终 decision；F 只过滤当前副本，L 仍由宿主自然重组。
  function isAnchoredContextGate(agent, events) {
    if (agent === undefined || agent === null) return false
    const planner = isPlannerChild(agent)
    const child = isChild(agent)
    return bootstrapOn(agent) && isBootstrapPhase(agent, events) && (planner || !child)
  }
  // 主会话派发通知注入：只走 pre-step decision.messages 追加（user 消息，source.kind 由消息工厂固定）。
  // 无待通知条目时原样返回 decision（零副作用）；会话事件已含 marker 的直接消费，不重复注入。
  function appendDispatchNotices(agent, decision, events) {
    if (isSubagentChild(agent)) return decision
    const header = agent !== undefined && agent !== null && agent.session !== undefined && agent.session !== null ? agent.session.header : undefined
    const mainSessionId = header !== undefined && header !== null ? header.id : undefined
    if (typeof mainSessionId !== 'string' || mainSessionId === '') return decision
    let pending = runtimeLifecycle.dispatchNotices.get(mainSessionId)
    if (pending === undefined) pending = new Map()
    if (!Array.isArray(decision.messages)) return decision
    try {
      // 去重必须基于同一份会话事件快照；租约不可用时不注入也不消费条目，留待下一次 pre-step。
      if (!Array.isArray(events)) return decision
      let agentsService
      try { agentsService = serviceGetUncaught(host, SERVICES.agents) } catch (error) { agentsService = undefined }
      try {
        if (agentsService !== undefined && agentsService !== null && typeof agentsService.list === 'function') {
          for (const child of agentsService.list()) {
            const header = child !== undefined && child !== null && child.session !== undefined && child.session !== null ? child.session.header : undefined
            if (header === undefined || header === null) continue
            if (header.parentSession !== mainSessionId || header.origin !== 'subagent') continue
            if (typeof header.id !== 'string' || header.id === '' || pending.has(header.id)) continue
            const options = child.options !== undefined && child.options !== null ? child.options : {}
            let current = {}
            try {
              const candidate = child.model !== undefined && child.model !== null && typeof child.model.current === 'function' ? child.model.current() : undefined
              if (candidate !== undefined && candidate !== null && typeof candidate === 'object') current = candidate
            } catch (error) {
              current = {}
            }
            pending.set(header.id, {
              role: dispatchNoticeRoleOf(child),
              sessionId: header.id,
              provider: typeof current.provider === 'string' && current.provider !== '' ? current.provider : typeof options.provider === 'string' ? options.provider : '',
              model: typeof current.model === 'string' && current.model !== '' ? current.model : typeof options.model === 'string' ? options.model : '',
              effort: typeof current.reasoningEffort === 'string' && current.reasoningEffort !== '' ? current.reasoningEffort : typeof options.reasoningEffort === 'string' ? options.reasoningEffort : '',
            })
          }
        }
      } catch (error) {
        console.warn('extra-plan: 驻留子代理派发通知补齐失败（不阻断注入）：' + (error instanceof Error ? error.message : String(error)))
      }
      const lines = []
      const consumed = []
      for (const [childId, entry] of [...pending.entries()]) {
        if (dispatchNoticeSent(events, dispatchNoticeMarker(childId))) {
          consumed.push(childId)
          continue
        }
        let provider = entry.provider
        let model = entry.model
        let effort = entry.effort
        try {
          const child = agentsService !== undefined && agentsService !== null && typeof agentsService.get === 'function' ? agentsService.get(childId) : undefined
          try {
            const current = child !== undefined && child !== null && child.model !== undefined && child.model !== null && typeof child.model.current === 'function' ? child.model.current() : undefined
            if (current !== undefined && current !== null && typeof current === 'object') {
              if (typeof current.provider === 'string' && current.provider !== '') provider = current.provider
              if (typeof current.model === 'string' && current.model !== '') model = current.model
              if (typeof current.reasoningEffort === 'string') effort = current.reasoningEffort
            }
          } catch (error) {
            // 模型当前值读取失败时保持登记值，后续仍允许请求头快照覆盖。
          }
          const childHeader = child !== undefined && child !== null && child.session !== undefined && child.session !== null && typeof child.session.requestHeader === 'function' ? child.session.requestHeader() : undefined
          const config = childHeader !== undefined && childHeader !== null && childHeader.config !== undefined && childHeader.config !== null ? childHeader.config : undefined
          if (config !== undefined) {
            if (typeof config.provider === 'string' && config.provider !== '') provider = config.provider
            if (typeof config.model === 'string' && config.model !== '') model = config.model
            if (typeof config.reasoningEffort === 'string') effort = config.reasoningEffort
          }
        } catch (error) {
          // 实时配置读取失败时沿用登记值，不阻断通知注入。
        }
        lines.push(dispatchNoticeText({ role: entry.role, sessionId: childId, provider, model, effort }))
        consumed.push(childId)
      }
      for (const childId of consumed) pending.delete(childId)
      if (lines.length === 0) return decision
      // 同一次 pre-step 的全部待通知只合成一条 user 消息，每个子代理一行（单条时无多余换行）。
      return { ...decision, messages: [...decision.messages, dispatchNoticeMessage(lines.join('\n'))] }
    } finally {
      if (pending.size === 0 && runtimeLifecycle.dispatchNotices.get(mainSessionId) === pending) runtimeLifecycle.dispatchNotices.delete(mainSessionId)
    }
  }
  // 主会话闸门状态重置提醒只在真人新消息被接纳的 pre-step 注入；同轮工具调用后的步骤不注入；
  // 新消息开启新状态窗，上一窗口末态复位为初始态，有实际变化才注入。
  function appendGateStateNotices(decision, events) {
    const messages = decision.messages
    if (!Array.isArray(events) || !Array.isArray(messages) || !hasAdmittedHumanMessage(messages)) return decision
    const texts = gateStateNoticeTextsForEvents(events, gateRuntime)
    if (texts.length === 0) return decision
    return { ...decision, messages: [...messages, ...texts.map(gateStateNoticeMessage)] }
  }
  let preStepWarned = false
  function warnPreStepFailure(error) {
    if (preStepWarned) return
    preStepWarned = true
    console.warn('extra-plan: agent/pre-step 后处理失败（已尽可能保留源过滤结果）：' + (error instanceof Error ? error.message : String(error)))
  }
  host.on('agent/pre-step', async (payload, next) => {
    const decision = await next()
    // 首轮相位判定用 observeSession 租约快照（异步钩子走租约快照通道）；
    // 租约拿不到时退化为未传 events，由 isBootstrapPhase 内部兜底，判定逻辑不变。
    let lease
    let gated
    let hideCreativeCatalog
    try {
      lease = await observeSessionLeaseOf(payload.agent)
      gated = isAnchoredContextGate(payload.agent, lease?.events)
      if (gated) {
        anchoredStepEndAgents.set(payload.agent.session, payload.agent)
        try { subscribeAnchoredStepEnd() } catch (error) {
          console.warn('extra-plan: step/end 引导收尾订阅失败（不阻断 pre-step）：' + (error instanceof Error ? error.message : String(error)))
        }
      }
      hideCreativeCatalog = shouldHideCreativeCatalog(payload.agent)
    } finally {
      if (lease !== undefined && typeof lease[Symbol.dispose] === 'function') lease[Symbol.dispose]()
    }
    // source gate 是关键边界：放在可降级的 creative/去重处理之外，失败不得发送未过滤 decision。
    const filtered = filterBootstrapContextDecision(decision, gated)
    let projected = filtered
    try {
      projected = hideCreativeCatalog ? projectSkillCatalogDecision(projected) : projected
      const session = payload.agent.session
      const visibleMessages = session !== undefined && session !== null && typeof session.deriveMessages === 'function'
        ? session.deriveMessages()
        : undefined
      projected = dedupeProjectedContextDecision(projected, visibleMessages)
      return projected
    } catch (error) {
      warnPreStepFailure(error)
      return projected
    }
  }, { prepend: true })

  host.on('agent/pre-step', async (payload, next) => {
    // 每次 pre-step 在 await next() 前捕获自己的 Agent；不得使用 apply 级共享引用。
    const agent = payload !== undefined && payload !== null ? payload.agent : undefined
    let initializationFailed = false
    if (agent !== undefined) {
      try {
        childBaseline(agent)
        // 名字集兜底刷新：web 会话先按默认预设发布；agent/created 与本处 pre-step 互补，
        // recompose 不重发前者时仍可补齐（同一 agent 重复 set 幂等）。
        applyToolSubset(agent, toolSubset)
        // 引导期收窄兜底：recompose 不重发 agent/created 的会话（Web 首启）在这里补 arm。
        armAnchoredToolRestriction(agent, 'pre-step')
        armCordisPresentationRestriction(agent, 'pre-step')
        armWaitAgentRestriction(agent, 'pre-step')
      } catch (error) {
        initializationFailed = true
        warnPreStepFailure(error)
      }
    }
    const decision = await next()
    // 引导期兜底释放：本步已进入 L 段（会话已有 tool/call）时解除收窄，使下一步装配回到完整工具面。
    // 宿主 assemble 早于 pre-step，故此处释放只影响下一步；初始化失败分支同样执行，不得跳过。
    if (agent !== undefined) {
      try {
        const releaseLease = await observeSessionLeaseOf(agent)
        try {
          if (!isBootstrapPhase(agent, releaseLease?.events)) {
            releaseAnchoredToolRestriction(agent)
            // 相位翻转刷新：引导期名字集为空，进入 L 相位必须重算，否则这 4 个工具永久不可见。
            // 该调用与释放同在既有 try 块内；刷新失败只 warn（applyToolSubset 内部吞错），不阻断 pre-step。
            applyToolSubset(agent, toolSubset)
          }
          // C=1 转档释放：中途切到 C=1 时解除 cordis 展示工具 deny；判据与 arm 同源（只读 creativeModeOn）。
          if (creativeModeOn(agent)) releaseCordisPresentationRestriction(agent)
        } finally {
          if (releaseLease !== undefined && typeof releaseLease[Symbol.dispose] === 'function') releaseLease[Symbol.dispose]()
        }
      } catch (error) {
        warnPreStepFailure(error)
      }
    }
    if (initializationFailed) return decision
    try {
      if (decision.kind !== 'enter') return decision
      if (agent === undefined) return decision
      // 先分派主会话分支：派发通知只挂在主会话下一次 pre-step 上；子代理仍走下方规划者预算分支或早退。
      if (!isSubagentChild(agent)) {
        const noticeLease = await observeSessionLeaseOf(agent)
        try {
          const events = noticeLease?.events
          const dispatched = appendDispatchNotices(agent, decision, events)
          // 派发通知先追加；闸门注入失败不丢已生成的派发通知。
          try {
            return appendGateStateNotices(dispatched, events)
          } catch (error) {
            warnPreStepFailure(error)
            return dispatched
          }
        } finally {
          try {
            if (noticeLease !== undefined && typeof noticeLease[Symbol.dispose] === 'function') noticeLease[Symbol.dispose]()
          } catch (error) {
            warnPreStepFailure(error)
          }
        }
      }
      if (!isPlannerChild(agent)) return decision
      if (!Array.isArray(decision.messages)) return decision
      let lease = await observeSessionLeaseOf(agent)
      try {
        // 预算告知（先于 suffix 拼接，suffix 为空也生效）+ 阈值提示（剩余 ≤3 且未注入过时追加一条）。
        const budgetNotice = budgetNoticeText(exploreBudget(agent))
        let messages = decision.messages.map((message) => withPlannerPromptSuffix(withBudgetNotice(message, budgetNotice), plannerPromptSuffix(agent)))
        // 本钩子是 async 钩子且已持有 observeSession 租约，事件一律取租约快照；
        // 租约不可用时记账相关逻辑（工具计数与阈值提示）显式跳过，不回落同步快照通道。
        const leaseEvents = lease === undefined ? undefined : lease.events
        if (!Array.isArray(leaseEvents)) return { ...decision, messages }
        const used = toolCallsSinceUser(leaseEvents, FREE_TOOLS)
        const reminder = budgetReminderText(exploreBudget(agent) - used, exploreBudget(agent), BUDGET_REMINDER_THRESHOLD)
        if (reminder !== '' && !budgetReminderSent(leaseEvents, '本轮探查预算还剩 ')) {
          messages = [...messages, budgetReminderMessage(reminder)]
        }
        return { ...decision, messages }
      } finally {
        if (lease !== undefined && typeof lease[Symbol.dispose] === 'function') lease[Symbol.dispose]()
      }
    } catch (error) {
      warnPreStepFailure(error)
      return decision
    }
  })

  // 2.5) 记录到达监听的请求失败快照及可用关联字段；RC 快照不保留原始 cause。
  // 记账之外，对明确的工具输入 JSON 错误做一次兜底（malformedRecovery，
  // 见模块级注释）：llm-retry 已返回 {kind:'retry'} 时原样透传（不与宿主重试叠加、不
  // 重复重试），否则交 malformedRecovery 判定——命中返回 retry 让 dsh-agent-loop 重试该
  // 步，未命中回退原 action 透传（其余失败码行为不变）。
  const diagPath = typeof cfg.diagFile === 'string' && cfg.diagFile !== '' ? cfg.diagFile : DEFAULT_DIAG_FILE
  let diagWarned = false
  // causeChainOf 从 lib/runtime-static.js 导入。

  function recordRequestError(payload) {
    try {
      const { attemptId, failure } = payload
      const { requestId, traceId, status } = failure ?? {}
      const row = {
        ts: new Date().toISOString(),
        sessionId: payload.agent !== undefined && payload.agent.session !== undefined ? payload.agent.session.header.id : '',
        role: payload.agent !== undefined ? (isPlannerChild(payload.agent) ? 'planner' : isSubagentChild(payload.agent) ? 'executor' : 'main') : 'unknown',
        turn: payload.turn,
        step: payload.step,
        provider: payload.provider,
        message: typeof failure?.message === 'string' ? failure.message.slice(0, 400) : '',
        ...(failure?.code !== undefined ? { code: String(failure.code) } : {}),
        ...(typeof attemptId === 'string' && attemptId !== '' ? { attemptId } : {}),
        ...(typeof requestId === 'string' && requestId !== '' ? { requestId } : {}),
        ...(typeof traceId === 'string' && traceId !== '' ? { traceId } : {}),
        ...(Number.isInteger(status) && status >= 100 && status <= 599 ? { status } : {}),
        causeChain: failure?.cause == null ? [] : causeChainOf(failure, 8),
      }
      if (!appendDiagnostic(host, payload.agent, diagPath, row, { reportPreparationError: true })) throw new Error('request diagnostics root unavailable')
    } catch (error) {
      if (!diagWarned) {
        diagWarned = true
        console.warn(`extra-plan: request-error diagnostics write failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }

  host.on('agent/request-finish', async (payload, next) => {
    const reason = payload !== undefined && payload !== null ? payload.reason : undefined
    // 只处理已到达本监听的 error/aborted，其余原因只调用一次 next() 透传。
    if (reason === undefined || reason === null || (reason.kind !== 'error' && reason.kind !== 'aborted')) return next()
    // 归一化回旧的失败 payload 形状，供 recordRequestError/malformedRecovery 原样读取 failure 与 provider。
    const failurePayload = { ...payload, failure: reason.failure, provider: payload.config?.provider }
    let action
    try {
      action = await next()
    } finally {
      recordRequestError(failurePayload)
    }
    if (action !== undefined && action !== null && action.kind === 'retry') return action
    return malformedRecovery(failurePayload) ?? action
  })

  // 2.6) 回合错误取证（agent/error 为 emit、同步回调）：宿主不把回合级错误写
  // console，由 recordAgentError 逐字落盘诊断文件供根因定位
  // （含子代理"腰斩"的流建立失败等 runTurn 级错误）；recordAgentError 内部全吞错、
  // 写失败仅一次性告警，监听器绝不放大故障。
  host.on('agent/error', (payload) => recordAgentError(payload, { ctx: host }))

  // 4) 会话销毁：同步状态回收 + 单会话状态回收。必须保持同步回调——agent/disposed 是
  //    emit/void，宿主调用监听器后只对返回的 Promise 挂 catch、不等待完成。
  //    本监听器不读事件、不写账本、不持有任何 usage cursor：用量账本由插件启动时扫描会话日志维护
  //    （唯一实现为 lib/usage-ledger.js）。
  //    顺序不可换：① 先释放 sdkTextCache；② 保留 pendingProbeClaims 的剩余数量告警语义，再删除
  //    该 session 的待认领计数（含 runCodeDenyRecords 的 PTC 拒绝记录桶）；③ 最后按
  //    sessionId 依次回收 lastSessionAnchors、toolJobsNoticesConsumed、
  //    subCallCounters 与 malformedRetried（MALFORMED 自愈限次账本）。
  //    重复 disposed 幂等；其它 session 的同名 rootCallId 与计数均不受影响。
  host.on('agent/disposed', (payload) => {
    const agent = payload.agent
    pendingPresetRestrictionArm.delete(agent)
    anchoredDiagState.delete(agent)
    if (agent !== undefined && agent !== null && anchoredStepEndAgents.get(agent.session) === agent) anchoredStepEndAgents.delete(agent.session)
    const sessionId = agent?.session?.header?.id
    if (typeof sessionId !== 'string') return
    try {
      sdkTextCache.dispose(agent)
    } catch (error) {
      console.warn('extra-plan: agent/disposed text cache cleanup failed: ' + (error instanceof Error ? error.message : String(error)))
    }
    const pending = runtimeLifecycle.pendingProbeCount(sessionId)
    if (Number.isInteger(pending) && pending > 0) {
      const warning = probeDisposalWarning(pending)
      if (warning !== null) console.warn(warning)
    }
    runtimeLifecycle.disposeSession(sessionId)
    malformedRetried.delete(sessionId)
  })

  // 3) anchored 引导（默认开）：主会话与规划子代理首轮极简；executor/reviewer/prober 不引导。
  //    native 首轮保留 bootstrap shell(s)+read，sections 仅 persona；Pure PTC
  //    首轮保留唯一 run_code、persona 与 tool:read 手写文案——宿主 tools:ptc-only 段已按
  //    用户要求停用、不透传；借宿主段名覆盖 text（cfg.bootstrapReadHint），不生成完整 SDK。
  //    无 shell 无 run_code 跳过+警告一次。钩子常驻（bootstrapOn=false 时也注册）：
  //    另负责按真实 schemas 优先、未折叠装配目录回退识别非 planner child 的只读分类（含 prober/reviewer），写入 per-agent
  //    缓存，供 pre-execute 拦截复用；bootstrapOn=false 时仍记录分类，不据此承诺 C 投影或执行隔离。
  const readOnlyChildren = new WeakSet()
  // 0.3.0 起宿主装配把 section 的 order 视为必填：缺省的段不再保证按序透传，
  // 故给 extra-plan 自造的 bootstrap / read 两段显式定序。1050 落在宿主
  // TOOL_PWSH(1010) 与 TOOL_READ(1100) 之间；两段相对顺序仍为 bootstrap 在前、read 在后。
  const BOOTSTRAP_SECTION_ORDER = 1050
  const READ_SECTION_ORDER = 1100

  // 装配诊断：每个 agent 按当前 apply 的 first/later 各保留一次成功装配判定，
  // 用于区分「工具面被宿主并集覆盖」与「引导分支根本没进入」这两种同源症状。
  host.on('system-prompt/assemble', async (assembly, context, next) => {
    const result = await next()
    const agent = context.agent
    if (agent === undefined) return result
    const planner = isPlannerChild(agent)
    const child = isChild(agent)
    const schemas = toolSchemasOf(agent)
    if (child && !planner) {
      // 只读分类使用 registry.schemas，而不是装配返回数组；模型可见隐藏不改变执行分类。
      if (schemas !== undefined) {
        if (schemasHasWriteTools(schemas)) readOnlyChildren.delete(agent)
        else readOnlyChildren.add(agent)
      } else if (catalogIsCollapsed(result.tools)) {
        readOnlyChildren.delete(agent)
      } else if (isReadOnlyChildByCatalog(result.tools)) {
        readOnlyChildren.add(agent)
      } else {
        readOnlyChildren.delete(agent)
      }
    }

    // 展示决策按 phase → creative → mode 分层；所有分支只返回模型可见副本。
    // 同步状态决定装配阶段；诊断快照不参与装配。
    const phase = isBootstrapPhase(agent) ? 'first' : 'later'
    const role = planner ? 'planner' : child ? 'executor' : 'main'
    // 呈现模式二值化：唯一来源是宿主装配结果里的 tools:ptc-only 段，由实际挂载的 ptc 执行器注入，其余 native。
    const mode = hasNonEmptySection(result.sections, PTC_SECTION_NAME) ? 'ptc' : 'native'
    const anchoredFirst = bootstrapOn(agent) && phase === 'first' && (role === 'main' || role === 'planner')
    const anchoredPtc = anchoredFirst && mode === 'ptc'
    let presented = result
    if (anchoredPtc) {
      // HP0/HP1：PTC 首轮只保留传输、persona 与手写 read 文案（覆盖 tool:read 的 text）；不先生成完整 SDK。
      presented = projectAssemblyForPresentation(result, schemas, {
        hideCordis: !creativeModeOn(agent),
        ptcOnly: true,
        keepSectionNames: new Set([PTC_SECTION_NAME, READ_SECTION_NAME]),
      })
    } else if (!creativeModeOn(agent)) {
      let sdkText
      // F/native 随后只返回 bootstrap shell(s)+read，不能为被剥离的完整 SDK 预热。
      if (!anchoredFirst && hasSection(result.sections, SDK_SECTION_NAME)) {
        let language = 'typescript'
        let ptcRuntime
        try {
          // ptcRuntime 服务由 @deepseek-ai/dsh-ptc-runtime-node 提供（宿主 patch 行 id: ptc-runtime）。
          ptcRuntime = serviceGetUncaught(host, SERVICES.ptcRuntime)
          if (ptcRuntime !== undefined && ptcRuntime !== null && typeof ptcRuntime.language === 'string') language = ptcRuntime.language
        } catch (error) { /* 缺少 ptcRuntime 时按测试/兼容默认使用 TypeScript renderer */ }
        try {
          const effectiveSchemas = toolSdkSchemasOf(agent) ?? schemas
          const installAnchor = installAnchorOf(host)
          // 0.4 宿主 renderSdk 口径：programFormat 取 runtime.programFormat（缺省 function-body，Node 为 scoped-repl）；
          // runtime.sandboxMode 已定义时对模型可见 schema 做与宿主同源的 confine 投影，缓存键含绑定后的 renderer 身份。
          const programFormat = ptcRuntime !== undefined && ptcRuntime !== null && typeof ptcRuntime.programFormat === 'string' && ptcRuntime.programFormat !== '' ? ptcRuntime.programFormat : 'function-body'
          const rendererInput = sdkSchemasForRendering(effectiveSchemas, ptcRuntime, installAnchor)
          const renderer = await resolveToolsSdkRenderer(language, installAnchor, programFormat)
          sdkText = await sdkTextCache.getOrCreate(agent, rendererInput, language, renderer)
        } catch (error) {
          console.warn('extra-plan: filtered tools:sdk render failed (' + (error instanceof Error ? error.message : String(error)) + ')')
          // 渲染失败时清空 SDK 段：assembly-presentation.js 仅在 typeof sdkText === 'string' 时替换 tools:sdk 文本，不清空会保留宿主未过滤原文（含 cordis_inspect 声明）
          sdkText = ''
        }
      }
      presented = projectAssemblyForPresentation(result, schemas, { sdkText, hideCordis: !creativeModeOn(agent), ptcOnly: mode === 'ptc' })
    } else if (mode === 'ptc') {
      // Pure PTC 的保留传输始终是唯一顶层工具；其余 binding 只在嵌套 SDK 中出现。
      presented = projectAssemblyForPresentation(result, schemas, { hideCordis: false, ptcOnly: true })
    } else {
      // C=1/native：不主动隐藏 Cordis 或替换 SDK；仅剥离 tool:cordis 段（该段不参与模型可见投影），
      // 两个展示工具保留在 SDK 原文中；展示投影不等于运行隔离，C=0 适用分支负责过滤/重渲（失败清空）。
      presented = projectAssemblyForPresentation(result, schemas, { hideCordis: false })
    }

    // v4 assemble-diag：当前 apply 内同一 Agent 的首次实际 F/L 各自最多成功落盘一次。
    // phaseSync=决策用同步判据；phaseLease=租约只读求值（仅取证对比，不参与 anchoredFirst 决策）；phaseSource=决策来源。

    const hasTools = Array.isArray(presented.tools) && presented.tools.length > 0
    let narrowed = null
    if (anchoredFirst && hasTools) {
      const shells = presented.tools.filter((tool) => tool !== null && typeof tool === 'object' && bootstrapShellTools.has(tool.name))
      const runCodes = presented.tools.filter((tool) => tool !== null && typeof tool === 'object' && tool.name === 'run_code')
      if (shells.length === 0 && runCodes.length === 0) {
        if (!bootstrapShellMissingWarned) {
          bootstrapShellMissingWarned = true
          console.warn('extra-plan: anchoredBootstrap enabled but neither a bootstrap shell nor run_code is present in the catalog — bootstrap skipped for this assembly')
        }
      } else {
        const keep = new Set([...shells.map((tool) => tool.name), ...(shells.length === 0 ? runCodes.map((tool) => tool.name) : []), ...bootstrapCommonTools])
        const bootstrapped = presented.tools.filter((tool) => tool !== null && typeof tool === 'object' && keep.has(tool.name))
        if (anchoredPtc) {
          const readSection = sectionOf(presented.sections, READ_SECTION_NAME)
          narrowed = { sections: [{ name: 'extra-plan-bootstrap', text: bootstrapPersona, order: BOOTSTRAP_SECTION_ORDER }, ...(readSection === undefined ? [{ name: READ_SECTION_NAME, text: bootstrapReadHint, order: READ_SECTION_ORDER }] : [{ ...readSection, text: bootstrapReadHint, order: READ_SECTION_ORDER }])], contexts: [], tools: bootstrapped }
        } else {
          narrowed = { sections: [{ name: 'extra-plan-bootstrap', text: bootstrapPersona, order: BOOTSTRAP_SECTION_ORDER }], contexts: [], tools: bootstrapped }
        }
      }
    } else if (anchoredFirst && !hasTools && anchoredPtc) {
      narrowed = { sections: [{ name: 'extra-plan-bootstrap', text: bootstrapPersona, order: BOOTSTRAP_SECTION_ORDER }, { name: READ_SECTION_NAME, text: bootstrapReadHint, order: READ_SECTION_ORDER }], contexts: [] }
    } else if (anchoredFirst && !hasTools) {
      narrowed = { sections: [{ name: 'extra-plan-bootstrap', text: bootstrapPersona, order: BOOTSTRAP_SECTION_ORDER }], contexts: [] }
    }
    // anchoredPtc 且 tools 缺失：仍按 persona 与手写 read 文案投影，tools 维持宿主原样
    const diagState = anchoredDiagStateOf(agent)
    const diagKey = phase === 'first' ? 'first' : 'later'
    const assembled = !anchoredFirst || narrowed === null ? presented : { ...presented, ...narrowed }
    if (diagState[diagKey] === false) {
      diagState[diagKey] = 'pending'
      const keypoint = phase === 'first' ? 'first-assembly' : 'first-after-tool-call'
      try {
        let phaseLease = 'unavailable'
        const lease = await observeSessionLeaseOf(agent)
        try {
          if (Array.isArray(lease?.events)) phaseLease = isBootstrapPhase(agent, lease.events) ? 'first' : 'later'
        } finally {
          if (typeof lease?.[Symbol.dispose] === 'function') lease[Symbol.dispose]()
        }
        if (appendDiagnostic(host, agent, 'extra-plan-anchored.jsonl', {
          ts: new Date().toISOString(),
          sessionId: typeof agent?.session?.header?.id === 'string' ? agent.session.header.id : '',
          event: 'assemble-diag',
          keypoint,
          phase,
          phaseSync: phase,
          phaseLease,
          phaseSource: 'sync-sessionEvents',
          anchoredFirst,
          mode,
          bootstrapOn: bootstrapOn(agent),
          role,
          toolsIn: Array.isArray(result.tools) ? result.tools.length : null,
          toolsOut: Array.isArray(assembled.tools) ? assembled.tools.length : null,
          toolsPresent: hasTools,
          sectionsIn: Array.isArray(result.sections) ? result.sections.map((section) => (section !== null && typeof section === 'object' ? section.name : null)) : null,
          sectionsOut: narrowed === null ? (Array.isArray(presented.sections) ? presented.sections.map((section) => (section !== null && typeof section === 'object' ? section.name : null)) : null) : narrowed.sections.map((section) => section.name),
          restrictions: restrictionsSnapshotOf(agent, diagState),
        })) diagState[diagKey] = true
      } catch (error) {
      } finally {
        if (diagState[diagKey] === 'pending') diagState[diagKey] = false
      }
    }

    return assembled
  })

  // 正式请求不得再选路：只保留启动期失败屏障和原有的额度继承。
  host.on('agent/request', async (payload, next) => {
    const resolved = await next()
    const agent = payload.agent
    if (agent === undefined || !isSubagentChild(agent)) return resolved
    const startupRoute = await childStartupRoutes.get(agent)?.promise
    if (startupRoute?.failure !== undefined) throw startupRoute.failure
    if (startupRoute === undefined) {
      // 冷恢复已有正式 header 时，由宿主沿用保存的请求控制项。
      try { if (agent.session?.requestHeader?.() != null) return resolved } catch {}
    }
    let agents
    try { agents = serviceGetUncaught(host, SERVICES.agents) } catch (error) { agents = undefined }
    const sources = resolveAgentRouteSources(agent, agents)
    let maxTokens
    if (isPlannerChild(agent)) {
      maxTokens = startupRoute === undefined ? sources.direct?.maxTokens : startupRoute.maxTokens
    } else {
      if (sources.available !== true || sources.direct === null) return resolved
      const parentConfig = sources.direct
      const routeExplicit = isExplicitRoute(resolved.provider, resolved.model, parentConfig.provider, parentConfig.model)
      const probe = schemasHasTool(toolSchemasOf(agent), 'save_probe')
      const tokenSource = probe && sources.source !== null ? sources.source : parentConfig
      maxTokens = routeExplicit || startupRoute === undefined ? tokenSource.maxTokens : startupRoute.maxTokens
    }
    return maxTokens === undefined ? resolved : { ...resolved, maxTokens }
  })

  // 单实例子调用上限与 PTC 拒绝记录由 runtime-lifecycle.js 持有。
  // 5) 硬闸门（tools/pre-execute）：规划子代理只读 + 探查硬上限；主会话三锚点（route、purpose、clarified）。
  host.on('tools/pre-execute', (exec, next) => {
    // 宿主 ToolExecution 形状只在 lib/host/tool-execution.js 读取（唯一入口 toolExecutionOf）：
    // 本判定链一律经 DTO 取事实，判决与 deny 文案仍由既有闸门函数决定。
    const call = toolExecutionOf(exec)
    if (exec === null || exec === undefined) {
      // null/undefined 入参必须抛 TypeError（不放行）；其它非对象入参取不到 agent 即放行，
      // 仍由 DTO 的 hasAgent=false 覆盖。
      throw new TypeError('extra-plan: tools/pre-execute 需要宿主 ToolExecution 对象')
    }
    if (call.hasAgent !== true) return next()
    const agent = call.agentRef
    // 引导期工具面收窄在首个工具调用前释放，使下一步装配
    // （宿主 assemble 早于 agent/pre-step）即为 L 段完整工具面。
    // 释放逻辑单一来源 releaseAnchoredToolRestriction（含诊断落盘），此处不内联释放实现。
    releaseAnchoredToolRestriction(agent)
    // 单次会话事件快照：本钩子内全部消费点（锚点扫描、tool-jobs 通知扫描、角色判定、
    // planner 闸门、main 闸门与状态推导）复用同一份快照引用，只取一次。宿主无参快照返回缓存全量
    // 视图（无新事件即同一引用），故此处只做快照来源收敛与可读性整理——不减少各消费点
    // 各自的 O(n) 扫描次数（6 个独立循环各自保持 O(n)）。
    // tools/pre-execute 是同步钩子；普通路径仍同步取一次 execEvents，只有名称解析按需返回 Promise，
    // 不新增 deprecated 读取，也不把监听器整体异步化。
    const execEvents = sessionEvents(agent.session)
    // 新用户消息或 send_message 续轮时，仅重置当前会话的列表与 rootCall 计数。
    {
      const sessId = agent.session.header.id
      let currentAnchor = -1
      for (let i = execEvents.length - 1; i >= 0; i -= 1) {
        const e = execEvents[i]
        if (e === null || typeof e !== 'object' || e.type !== 'user/message') continue
        const d = e.data
        const kind = d !== null && typeof d === 'object' && d.source !== null && typeof d.source === 'object' ? d.source.kind : ''
        if (kind === 'user' || kind === 'agent-message') {
          currentAnchor = i
          break
        }
      }
      const lastAnchor = lastSessionAnchors.get(sessId)
      if (lastAnchor !== currentAnchor) {
        // 只清当前 session：列表守卫与该会话的 rootCall 桶。已消费 notice-id 集合
        // 跨用户/agent-message 锚点保留，直到 agent/disposed 的 disposeSession 按 session 回收。
        // subCallCounters 已按 sessionId 分桶，故删除全局 clear()——它会把其它 session
        // 正在执行的 run_code 子调用计数一并清掉（跨会话锚点互不干扰）。
        subCallCounters.delete(sessId)
        pollGuardCounters.delete(sessId)
        lastSessionAnchors.set(sessId, currentAnchor)
      }
    }
    // tool-jobs 完成通知 durable fallback：仅扫描 user/message 事件；实时 claimed 主入口与此处
    // 复用同一个 consumeToolJobsNotice 幂等 helper，claimed 尚未进入 durable snapshot 时也能解锁。
    for (const se of execEvents) {
      if (se === null || typeof se !== 'object' || se.type !== 'user/message') continue
      consumeToolJobsNotice(agent, se.data)
    }
    // 控制工具硬闸必须使用原始子代理判定：不依赖 live parent，覆盖 unknown、断链与恢复 child。
    const subagentChild = isSubagentChild(agent, execEvents)
    // 1b 硬拒：闸门与用户提问只属于主会话。用原始 subagentChild 判定（含 unknown/断链 child），
    // 且置于全部角色闸门之前——否则 planner 会先被 plannerGateReason 以别的文案拒绝，
    // 执行者与断链 child 也会走进各自分支；这里统一给同一句主会话归属说明。
    if (subagentChild && (call.toolName === 'ask_user_question' || call.toolName === 'extra_plan_gate')) {
      const gateUserDenyReason = '子代理不得调用「' + call.toolName + '」：闸门与用户提问只属于主会话，如需澄清请把问题写进最终回复由主会话转达'
      recordRunCodeDeny(agent, exec, gateUserDenyReason)
      return { kind: 'deny', reason: gateUserDenyReason }
    }
    const child = childBaseline(agent, execEvents)
    const planner = isPlannerChild(agent, execEvents)
    const controlReason = subagentChild ? childControlGateReason(exec) : null
    if (controlReason !== null) {
      recordRunCodeDeny(agent, exec, controlReason)
      return { kind: 'deny', reason: controlReason }
    }
    // 执行者与断链 child 的 run_code 先只做控制成员预审，再进入既有角色/root 闸门。
    if (subagentChild && call.toolName === 'run_code') {
      const controlRunReason = runCodeGroupDenyReason(undefined, exec, { kind: 'child' }, { controlOnly: true, gateRuntime })
      if (controlRunReason !== null) {
        recordRunCodeDeny(agent, exec, controlRunReason)
        return { kind: 'deny', reason: controlRunReason }
      }
    }
    // 探查者委派属只读探查能力（与 read/glob/grep 同级）：主会话在任意路由状态放行，
    // 委派工具已无后台参数，固定后台语义上移宿主；本处只保留角色判定。
    // 置于 planner/child 判定之前，但闸门函数内首先按角色拒绝 planner：
    // subagent_probe 仅主会话可委派；放行时挂「待认领计数」，由探查子会话在 agent/created 或 pre-step
    // 按身份优先认领，仅缺失字符串身份时按父会话计数兼容回退；此处只记录放行，不改变探查资格。
    if (call.toolName === 'subagent_probe') {
      const reason = subagentProbeGateReason(exec, planner ? 'planner' : subagentChild ? 'child' : 'main')
      if (reason !== null) {
        recordRunCodeDeny(agent, exec, reason)
        return { kind: 'deny', reason }
      }
      const parentId = agent.session.header.id
      recordProbeClaim(parentId)
      return next()
    }
    if (planner) {
      let reason = plannerGateReason(exec, execEvents, exploreBudget(agent))
      // 预算耗尽时 run_code 不在此直拒：plannerGateReason 对 run_code 仅可能因预算耗尽返回非 null
      // （run_code 非 write/edit/pwsh/bash/job_output），置 null 让预算判定进入组判定——组判定内按白名单把关：
      // 成员组非空且全部 ∈ FREE_TOOLS 才放行；含非白名单成员或空组/动态访问 → 拒绝（动态拼接文案）。
      if (call.toolName === 'run_code' && reason !== null) reason = null
      if (reason !== null) {
        recordRunCodeDeny(agent, exec, reason)
        return { kind: 'deny', reason }
      }
      if (call.toolName === 'run_code') {
        const runReason = runCodeGroupDenyReason(undefined, exec, { kind: 'planner' }, { events: execEvents, exploreBudget: exploreBudget(agent), runcodeCatchGate: runcodeCatchGateOn(agent), gateRuntime })
        if (runReason !== null) {
          recordRunCodeDeny(agent, exec, runReason)
          return { kind: 'deny', reason: runReason }
        }
      }
      if (planner && isRunCodeSubCall(exec)) {
        const rid = call.rootCallId
        const capReason = noteRunCodeSubCall(agent, agent.session.header.id, rid)
        if (capReason !== null) {
          recordRunCodeDeny(agent, exec, capReason)
          return { kind: 'deny', reason: capReason }
        }
      }
      return next()
    }
    if (child) {
      // 只读子代理（reviewer/probe，真实工具集判定命中缓存）：write/edit 与 pwsh/bash 写命令
      // 一律拒绝；文案按 save_probe 信号区分（probe 走「探查者只读」，reviewer 文案逐字保持）。
      if (readOnlyChildren.has(agent)) {
        const probe = schemasHasTool(toolSchemasOf(agent), 'save_probe')
        const reason = childReadonlyGateReason(exec, probe)
        if (reason !== null) {
          recordRunCodeDeny(agent, exec, reason)
          return { kind: 'deny', reason }
        }
        if (call.toolName === 'run_code') {
          const runReason = runCodeGroupDenyReason(undefined, exec, { kind: 'child', readOnly: true, probe }, { runcodeCatchGate: runcodeCatchGateOn(agent), gateRuntime })
          if (runReason !== null) {
            recordRunCodeDeny(agent, exec, runReason)
            return { kind: 'deny', reason: runReason }
          }
        }

      }
      return next() // 执行者子代理豁免（目录含 write/edit，缓存未命中）
    }

    const state = deriveFlowState(execEvents, gateRuntime)
    // 本轮局部 Set/Map 把 send_message.agent 名称/路径引用解析为 Session ID；
    // 目标 ID 只经 messageTargetIdOf 解析，未提供该回调时按 fail-open 放行。
    const messageTargetRefs = new Set()
    const messageTargetIds = new Map()
    // 目标预设身份预取表：targetId → 预设名（null = 无法判定）。冷目标的身份只能异步读，
    // 故在 resolveName 之后预取、复用同一批 targetId，供下面的同步闸门回调直接读取。
    const messageTargetPresets = new Map()
    const messageTargetIdOf = (args) => {
      if (args !== undefined && args !== null && typeof args === 'object' && typeof args.agent === 'string') {
        const ref = args.agent
        const targetId = messageTargetIds.get(ref)
        if (targetId !== undefined) return targetId
        messageTargetRefs.add(ref)
        return null
      }
      // 只认 args.agent（名称/路径引用）路径：无该引用一律 null，调用方据此跳过 running 判定。
      return null
    }
    // 主闸门的同步回调：先读本轮预取表，再以宿主适配器兜底（驻留目标可同步判定）；
    // 冷目标未预取到时不能进同步闸门，按 fail-open 返回 null；异常一律折叠为 null。
    const targetPresetOf = (targetId) => {
      if (typeof targetId !== 'string') return null
      try {
        const prefetched = messageTargetPresets.get(targetId)
        if (prefetched !== undefined) return prefetched
        const direct = targetAgentPresetOf(host, targetId, { signal: call.signal })
        return typeof direct === 'string' ? direct : null
      } catch (error) {
        return null
      }
    }
    const gateCtx = { events: execEvents, planToolName, pollGuardCounters, runcodeCatchGate: runcodeCatchGateOn(agent), gateRuntime, getAgents: () => serviceGetUncaught(host, SERVICES.agents), messageTargetIdOf, targetPresetOf }
    let finished = false
    const finish = (reason) => {
      if (finished) return undefined
      finished = true
      if (reason !== null) {
        recordRunCodeDeny(agent, exec, reason)
        return { kind: 'deny', reason }
      }
      // 列表查询只在放行后记账。
      recordPollGuardCall(agent, exec, pollGuardCounters)
      return next()
    }
    const reason = mainGateReason(state, exec, gateCtx)
    if (reason !== null || messageTargetRefs.size === 0) return finish(reason)
    const subagents = serviceGetUncaught(host, SERVICES.subagents)
    if (subagents === undefined || subagents === null || typeof subagents.resolveName !== 'function') {
      throw new Error('extra-plan: send_message 使用 agent 名称/路径时需要宿主 subagents.resolveName(agent, ref, exec.signal) 能力')
    }
    return (async () => {
      for (const ref of messageTargetRefs) {
        const targetId = await subagents.resolveName(agent, ref, call.signal)
        if (typeof targetId !== 'string' || targetId.length === 0) {
          throw new Error('extra-plan: subagents.resolveName(agent, ref, exec.signal) 必须返回非空字符串 Session ID')
        }
        messageTargetIds.set(ref, targetId)
      }
      // 冷目标身份预取：resolveName 循环之后、第二次主闸门之前插入，复用本轮 messageTargetIds
      // （不新增 resolveName 调用）；预取失败写 null（无法判定）按 fail-open 放行，不阻断流程。
      for (const targetId of messageTargetIds.values()) {
        try {
          messageTargetPresets.set(targetId, await targetAgentPresetOf(host, targetId, { signal: call.signal }))
        } catch (error) {
          messageTargetPresets.set(targetId, null)
        }
      }
      return finish(mainGateReason(state, exec, gateCtx))
    })()
  })

  // 6) 呈现兜底（tools/post-execute）：run_code 失败结果的 error.message 含本插件刚记下的
  //    闸门拒绝 reason（精确子串 'ToolCallError: <reason>'）时，把失败结果 content 改写为
  //    「Error: <reason>」——宿主英文包装（'code run failed (exception)' + worker.cjs 堆栈）
  //    不再进入模型上下文。只改 content（PostToolDecision 禁止对失败结果替换 value）。
  //    fail-open：无记录/未命中/非 run_code/非失败一律 next() 透传（不吞错）；命中与未命中
  //    都在读取后清掉本 root 记录（消费即清）；钩子内异常由宿主 catch 后按 toolErrorResult 兜底。
  host.on('tools/post-execute', (exec, result, next) => {
    const call = toolExecutionOf(exec)
    if (call.ok !== true) return next()
    if (call.hasAgent !== true || call.toolName !== 'run_code') return next()
    if (result === null || typeof result !== 'object' || result.isError !== true) return next()
    const agentRef = call.agentRef
    const sessionId = agentRef.session !== undefined && agentRef.session !== null && agentRef.session.header !== undefined && agentRef.session.header !== null ? agentRef.session.header.id : ''
    const rootId = call.rootId
    const reasons = runtimeLifecycle.takeRunCodeDenyRecords(sessionId, rootId)
    if (reasons === undefined || reasons.size === 0) return next()
    const error = result.error
    const message = error !== null && error !== undefined && typeof error === 'object' && typeof error.message === 'string' ? error.message : ''
    let matched = null
    for (const reason of reasons) {
      if (reason !== '' && message.includes('ToolCallError: ' + reason)) { matched = reason; break }
    }
    if (matched === null) return next()
    return { kind: 'accept', content: [{ type: 'text', text: 'Error: ' + matched }] }
  })
}
