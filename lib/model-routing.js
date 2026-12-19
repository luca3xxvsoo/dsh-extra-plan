// planner 与非 planner child 的模型路由。
// 纯 helper 重新导出供测试；createModelRouting 持有每次 apply 的 WeakMap 缓存和
// 延迟 host/config getter，避免 Agent 结果跨插件实例；模块不 import index.js，
// 会话分类统一来自 agent-session.js。
import { appendFileSync } from 'node:fs'
import { userMessageOf } from './host/llm-message.js'
import { isSubagentChild } from './agent-session.js'
import { DEFAULT_SETTINGS, getSettingDefinition, validateSettingValue } from './settings-contract.js'

// 显式路由判定（对齐官方 model-selection.ts L118-119 routeChanged 口径：
// provider 或 model 任一与父值不同即视为显式）。空串/undefined 视为「无选择」。
export function isExplicitRoute(rProvider, rModel, pProvider, pModel) {
  const rp = typeof rProvider === 'string' && rProvider !== '' ? rProvider : undefined
  const rm = typeof rModel === 'string' && rModel !== '' ? rModel : undefined
  if (rp !== undefined && (rp !== pProvider || rm !== pModel)) return true
  if (rm !== undefined && rm !== pModel) return true
  return false
}

// 显式 effort 判定（对齐官方 L189-190）：只有 resolved 存在且 ≠ 父值才算显式；
// undefined/空串（adapter 默认被 requestProposal 剥除后）不算显式。
export function isExplicitEffort(rEffort, pEffort) {
  return typeof rEffort === 'string' && rEffort !== '' && rEffort !== pEffort
}

// probe（探查者）子代理模型跟随完整父链的顶层配置：沿 parentSession 链上溯，取顶层主会话
// requestHeader().config 作为 provider/model/maxTokens 注入源。链任一层断裂（get 失败、
// requestHeader 非函数或抛异常、config 为 null、depth 达 8 上限）时 source 为空；插件不构造
// 直接父回退。非严格路径返回空路由配置，严格路径阻断，不推断宿主后续继承。模块顶层纯
// 函数不引用 probeClaimFor/pendingProbeClaims/plannerModelCache/getPlannerModel/ctx 闭包变量，
// 保留该快照/来源并经 decisions 导出，供场景测试直接复用。
function requestConfigSnapshot(agent) {
  if (agent === undefined || agent === null || agent.session === undefined || agent.session === null) return null
  if (typeof agent.session.requestHeader !== 'function') return null
  let header
  try { header = agent.session.requestHeader() } catch (error) { return null }
  const config = header !== undefined && header !== null && header.config !== undefined && header.config !== null ? header.config : null
  if (config === null || typeof config !== 'object') return null
  return {
    provider: typeof config.provider === 'string' && config.provider !== '' ? config.provider : undefined,
    model: typeof config.model === 'string' && config.model !== '' ? config.model : undefined,
    maxTokens: typeof config.maxTokens === 'number' && config.maxTokens > 0 ? config.maxTokens : undefined,
    reasoningEffort: typeof config.reasoningEffort === 'string' ? config.reasoningEffort : '',
  }
}

function agentFromRegistry(agents, id) {
  if (agents === undefined || agents === null || typeof agents.get !== 'function') return undefined
  try { return agents.get(id) } catch (error) { return undefined }
}

// 返回直接父与顶层主会话的 owned route snapshot；链断裂时不把中间 child 当主会话。
export function resolveAgentRouteSources(agent, agents) {
  const header = agent !== undefined && agent !== null && agent.session !== undefined && agent.session !== null && agent.session.header !== undefined && agent.session.header !== null ? agent.session.header : null
  const parentSession = header !== null ? header.parentSession : undefined
  if (typeof parentSession !== 'string') return { available: false, complete: false, direct: null, source: null }
  const parent = agentFromRegistry(agents, parentSession)
  const direct = requestConfigSnapshot(parent)
  if (direct === null) return { available: false, complete: false, direct: null, source: null }
  let source = direct
  let current = parent
  let complete = true
  let depth = 0
  // 父链上行判定走 header-only（传空 events）降级：isSubagentChild 的 header origin/delegationDepth
  // 判据足以识别子代理会话（header 必带标记），事件流 descriptor 兜底不再使用。
  // 不迁 observeSession：它是 async，本循环在同步上下文无法 await；而 resolveAgentRouteSources 被
  // 生产入口（index.js 的 agent/request 决策面）与模块内 nonPlannerRouteSources 同步直调，
  // 改 async 会破坏调用契约。故这里跳过事件流扫描。
  while (isSubagentChild(current, [])) {
    const currentHeader = current !== undefined && current !== null && current.session !== undefined && current.session !== null && current.session.header !== undefined && current.session.header !== null ? current.session.header : null
    const upId = currentHeader !== null ? currentHeader.parentSession : undefined
    if (typeof upId !== 'string') { complete = false; break }
    const up = agentFromRegistry(agents, upId)
    if (up === undefined) { complete = false; break }
    const upConfig = requestConfigSnapshot(up)
    if (upConfig === null) { complete = false; break }
    current = up
    source = upConfig
    depth += 1
    if (depth >= 8) { complete = false; break }
  }
  return { available: true, complete, direct, source: complete ? source : null }
}

function catalogModelIds(models) {
  if (!Array.isArray(models)) return []
  return models.map((item) => item !== null && typeof item === 'object' ? item.id : undefined).filter((id) => typeof id === 'string' && id !== '')
}

// 排除已经试过的原样 ID，按不同真实拼写判定是否唯一。
function uniqueCaseVariant(ids, requested) {
  if (requested === '') return undefined
  const folded = requested.toLowerCase()
  let variant
  for (const id of ids) {
    if (typeof id !== 'string' || id === requested || id.toLowerCase() !== folded) continue
    if (variant !== undefined && id !== variant) return undefined
    variant = id
  }
  return variant
}

function matchCatalogModelId(ids, requested) {
  if (requested === '') return undefined
  return ids.includes(requested) ? requested : uniqueCaseVariant(ids, requested)
}

// planner-model 可用性判定（纯函数；唯一调用方是 resolvePlannerEntry）。
// 输入：plannerModel（string，'' = 设置页显式清空 = 继承主会话模型）、provider（父会话
// provider，可能 undefined）、catalog（模型目录查询结果描述）：
//   { kind: 'ok', ids: [...] }  目录查询成功且清单非空
// | { kind: 'empty' }           适配器未覆写发现能力（静默返回 []）
// | { kind: 'error' }           查询抛错（如 provider 未注册 → NO_ADAPTER）
// | { kind: 'no-llm' }          取不到 llm 服务 / 未发起查询
// 输出：{ use, degraded, diag, reason }
//   use      = 是否用 plannerModel 覆盖 model（false = planner 继承主会话模型）
//   degraded = 是否发生「静默降级」（配置的模型未被采用，供口径/回溯）
//   diag     = 需要落盘诊断时的 decision 值，否则 null
//   reason   = 判定原因（诊断留痕用）
// 规则（顺序即设计口径）：
//   1. plannerModel === '' → 不覆盖（空设置表示继承），不落诊断；
//   2. plannerModel 非空且 provider 有值：
//      a. 目录成功、清单非空且未命中 → 不覆盖（静默降级，diag:'inherit-parent'）；
//      b. 清单为空 / 抛错 / 取不到 llm → 保守沿用 plannerModel（目录 advisory：
//         空清单≠不可用，防误杀未实现发现能力的适配器），diag:'keep-planner-model'；
//      c. 命中 → 覆盖（现行为），不落诊断；
//   3. plannerModel 非空且 provider 无值（父会话空闲等）→ 沿用 plannerModel，不落诊断。
export function decidePlannerModelUse(plannerModel, provider, catalog) {
  const configured = typeof plannerModel === 'string' ? plannerModel : ''
  if (configured === '') return { use: false, degraded: false, diag: null, reason: 'empty-config' }
  if (typeof provider !== 'string' || provider === '') return { use: true, degraded: false, diag: null, reason: 'no-provider' }
  const kind = catalog !== null && typeof catalog === 'object' && typeof catalog.kind === 'string' ? catalog.kind : 'no-llm'
  if (kind === 'ok') {
    const ids = Array.isArray(catalog.ids) ? catalog.ids : []
    if (matchCatalogModelId(ids, configured) !== undefined) return { use: true, degraded: false, diag: null, reason: 'catalog-hit' }
    return { use: false, degraded: true, diag: 'inherit-parent', reason: 'catalog-miss' }
  }
  if (kind === 'empty') return { use: true, degraded: false, diag: 'keep-planner-model', reason: 'catalog-empty' }
  if (kind === 'error') return { use: true, degraded: false, diag: 'keep-planner-model', reason: 'catalog-error' }
  return { use: true, degraded: false, diag: 'keep-planner-model', reason: 'catalog-unavailable' }
}

// 兼容旧默认导出；实际计时用选路尝试冻结的值。
const probeTimeoutSetting = getSettingDefinition('modelProbeTimeoutSeconds')
export const PLANNER_PROBE_TIMEOUT_MS = DEFAULT_SETTINGS.modelProbeTimeoutSeconds * 1000
// 跨 Provider 严格候选探针的并发上限（硬编码常量，不新增任何配置项、不经 cfg.* 读取）：
// planner 与非 planner 候选循环共用同一个有界并发池，超出上限的候选排队等待，
// 全部候选结束后才按发起顺序收集结果并排序选择（选择结果与串行实现逐项一致）。
export const PLANNER_PROBE_CONCURRENCY = 5
export const PLANNER_BLOCKED_REASON = 'extra-plan: planner request blocked: no verified planner route'
export const NON_PLANNER_BLOCKED_REASON = 'extra-plan: non-planner request blocked: no verified non-planner route'

function comparePlannerText(a, b) {
  const left = typeof a === 'string' ? a : ''
  const right = typeof b === 'string' ? b : ''
  return left < right ? -1 : left > right ? 1 : 0
}

function plannerProviderRank(providerId, parentProvider) {
  if (providerId === 'deepseek-official') return 2
  if (typeof parentProvider === 'string' && parentProvider !== '' && providerId === parentProvider) return 1
  return 0
}

export function sortPlannerCandidates(candidates, parentProvider) {
  return [...candidates].sort((left, right) => {
    const leftRank = plannerProviderRank(left.id, parentProvider)
    const rightRank = plannerProviderRank(right.id, parentProvider)
    if (leftRank !== rightRank) return leftRank - rightRank
    if (leftRank === 0) {
      const byName = comparePlannerText(left.name, right.name)
      if (byName !== 0) return byName
    }
    return comparePlannerText(left.id, right.id)
  })
}

function plannerAbortError(signal) {
  const reason = signal !== undefined && signal !== null ? signal.reason : undefined
  return reason instanceof Error ? reason : new Error('extra-plan: planner probe aborted')
}

export function throwIfRouteAborted(signal) {
  if (signal?.aborted) throw plannerAbortError(signal)
}

function awaitRoutePending(pending, parentSignal, removePending) {
  if (parentSignal === undefined || parentSignal === null || typeof parentSignal.addEventListener !== 'function') return pending
  if (parentSignal.aborted) {
    if (typeof removePending === 'function') removePending()
    throw plannerAbortError(parentSignal)
  }
  return new Promise((resolve, reject) => {
    let done = false
    const cleanup = () => {
      if (typeof parentSignal.removeEventListener === 'function') parentSignal.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      if (done) return
      done = true
      cleanup()
      if (typeof removePending === 'function') removePending()
      reject(plannerAbortError(parentSignal))
    }
    parentSignal.addEventListener('abort', onAbort, { once: true })
    pending.then((entry) => {
      if (done) return
      done = true
      cleanup()
      resolve(entry)
    }, (error) => {
      if (done) return
      done = true
      cleanup()
      reject(error)
    })
    if (parentSignal.aborted) onAbort()
  })
}

// 只对正在进行的拥有者取消作废，稳定成功与失败仍属于该 Agent。
export async function resolveCachedRoute(cache, agent, signal, resolve) {
  throwIfRouteAborted(signal)
  let record = cache.get(agent)
  if (record === undefined || record.ownerSignal?.aborted) {
    const attempt = { ownerSignal: signal, promise: undefined }
    attempt.promise = Promise.resolve().then(async () => {
      try {
        throwIfRouteAborted(signal)
        const entry = await resolve()
        throwIfRouteAborted(signal)
        return entry
      } catch (error) {
        if (signal?.aborted) {
          if (cache.get(agent) === attempt) cache.delete(agent)
          throwIfRouteAborted(signal)
        }
        throw error
      } finally {
        attempt.ownerSignal = undefined
      }
    })
    cache.set(agent, attempt)
    record = attempt
  }
  return awaitRoutePending(record.promise, signal)
}

// ── per-apply 工厂：planner / 非 planner 单点解析 ──
// 注入配置和 llm / agents / 诊断落盘路径的惰性 getter。
export function createModelRouting({ getPlannerModel, getOtherAgentModel, getCrossProviderPlannerModel, getModelProbeTimeoutSeconds, getLlm, getAgents, getDiagPath }) {
const plannerModelCache = new WeakMap()
const otherAgentModelCache = new WeakMap()

// 只有新尝试取值一次；它的枚举、队列与后续变体均复用同一数值。
function snapshotProbeTimeoutMs(agent) {
  const seconds = getModelProbeTimeoutSeconds?.(agent)
  return validateSettingValue(probeTimeoutSetting, seconds) ? seconds * 1000 : PLANNER_PROBE_TIMEOUT_MS
}

// 用一个本地 AbortController 同时覆盖 listModels、prepareCall 和完整 stream；listModels
// 没有 signal 参数，Promise.race 只解除本解析等待，不能替第三方 adapter 撤销遗留 I/O。
async function withPlannerProbeDeadline(operation, parentSignal, timeoutMs) {
  if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
  const controller = new AbortController()
  let timedOut = false
  let parentAbortListener = null
  if (parentSignal !== undefined && parentSignal !== null && typeof parentSignal.addEventListener === 'function') {
    parentAbortListener = () => controller.abort(plannerAbortError(parentSignal))
    parentSignal.addEventListener('abort', parentAbortListener, { once: true })
    if (parentSignal.aborted) parentAbortListener()
  }
  const timeout = setTimeout(() => {
    timedOut = true
    controller.abort(new Error('extra-plan: planner route probe timed out'))
  }, timeoutMs)
  let abortListener = null
  const aborted = new Promise((resolve, reject) => {
    abortListener = () => reject(controller.signal.reason instanceof Error ? controller.signal.reason : new Error('extra-plan: planner probe aborted'))
    if (controller.signal.aborted) abortListener()
    else controller.signal.addEventListener('abort', abortListener, { once: true })
  })
  const pending = Promise.resolve().then(() => {
    throwIfRouteAborted(controller.signal)
    return operation(controller.signal)
  })
  pending.catch(() => {})
  try {
    return await Promise.race([pending, aborted])
  } catch (error) {
    if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
    if (timedOut) return { timeout: true }
    throw error
  } finally {
    clearTimeout(timeout)
    if (parentAbortListener !== null && parentSignal !== undefined && parentSignal !== null && typeof parentSignal.removeEventListener === 'function') parentSignal.removeEventListener('abort', parentAbortListener)
    if (abortListener !== null) controller.signal.removeEventListener('abort', abortListener)
  }
}

async function listAdvisoryModels(llm, provider, parentSignal, timeoutMs) {
  const result = await withPlannerProbeDeadline(() => llm.listModels(provider), parentSignal, timeoutMs)
  if (result?.timeout === true) throw new Error('extra-plan: model catalog timed out')
  return result
}

// 原样候选的目录检查与真实探针共用一个 deadline；变体复用已确认目录。

async function probePlannerRoute(llm, provider, model, parentSignal, reasoningEffort, timeoutMs, checkCatalog, onCatalog) {
  try {
    const result = await withPlannerProbeDeadline(async (signal) => {
      if (checkCatalog) {
        if (typeof llm.listModels !== 'function') return false
        const models = await llm.listModels(provider)
        if (signal.aborted) return false
        const ids = catalogModelIds(models)
        onCatalog?.(provider, ids)
        if (!ids.includes(model)) return false
      }
      if (typeof llm.prepareCall !== 'function') return false
      const prepared = await llm.prepareCall({ provider, model, maxTokens: 1, ...(typeof reasoningEffort === 'string' && reasoningEffort !== '' ? { reasoningEffort } : {}) }, signal)
      if (prepared === null || typeof prepared !== 'object' || typeof prepared.stream !== 'function') return false
      const preparedConfig = prepared.config
      if (preparedConfig === null || typeof preparedConfig !== 'object' || preparedConfig.provider !== provider || preparedConfig.model !== model) return false
      const request = {
        provider: preparedConfig.provider,
        model: preparedConfig.model,
        ...(preparedConfig.reasoningEffort === undefined ? {} : { reasoningEffort: preparedConfig.reasoningEffort }),
        ...(preparedConfig.temperature === undefined ? {} : { temperature: preparedConfig.temperature }),
        ...(preparedConfig.maxTokens === undefined ? {} : { maxTokens: preparedConfig.maxTokens }),
        ...(preparedConfig.stop === undefined ? {} : { stop: preparedConfig.stop }),
        // source 用生产者自有 kind（v4 行准入禁止旧包裹形状：kind 取旧兜底值 plugin + plugin 包名字段）；与插件其余注入消息同形。
        messages: [userMessageOf({ source: { kind: 'plugin:dsh-extra-plan' }, content: [{ type: 'text', text: 'OK' }] })],
        signal,
      }
      let finishCount = 0
      let finishKind = ''
      for await (const chunk of prepared.stream(request)) {
        if (chunk !== null && typeof chunk === 'object' && chunk.type === 'finish') {
          finishCount += 1
          finishKind = chunk.reason !== null && typeof chunk.reason === 'object' && typeof chunk.reason.kind === 'string' ? chunk.reason.kind : ''
        }
      }
      return finishCount === 1 && finishKind !== '' && finishKind !== 'error' && finishKind !== 'aborted'
    }, parentSignal, timeoutMs)
    return result === true
  } catch {
    if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
    return false
  }
}

// 有界并发探针池（上限 PLANNER_PROBE_CONCURRENCY）：候选按入参顺序启动，超出上限的排队；
// 每个出队候选各自走 probePlannerRoute（独立 AbortController 与时钟，共用本次尝试的限时值），
// 返回值与入参一一对应且按发起顺序排列（完成顺序不影响结果）——调用方因此可在全部候选结束后
// 按发起顺序收集成功候选再排序，与串行实现的选择结果完全一致。
// 任一候选抛出（父 turn abort 原样传播）→ 整体 reject；其余候选的 rejection 由 Promise.all 一并接住。
async function probePlannerCandidates(llm, candidates, model, parentSignal, reasoningEffort, timeoutMs, onCatalog) {
  const outcomes = new Array(candidates.length)
  let next = 0
  const worker = async () => {
    for (;;) {
      const index = next
      next += 1
      if (index >= candidates.length) return
      outcomes[index] = await probePlannerRoute(llm, candidates[index].id, model, parentSignal, reasoningEffort, timeoutMs, onCatalog !== undefined, onCatalog)
    }
  }
  const width = Math.min(PLANNER_PROBE_CONCURRENCY, candidates.length)
  const workers = []
  for (let i = 0; i < width; i += 1) workers.push(worker())
  await Promise.all(workers)
  return outcomes
}

function uniqueProviderCandidates(listedProviders) {
  const seenProviderIds = new Set()
  const candidates = []
  for (const listed of listedProviders) {
    if (listed === null || typeof listed !== 'object' || typeof listed.id !== 'string' || listed.id === '' || seenProviderIds.has(listed.id)) continue
    seenProviderIds.add(listed.id)
    candidates.push({ id: listed.id, name: typeof listed.name === 'string' ? listed.name : listed.id })
  }
  return candidates
}

// planner/non-planner strict 路径共用 provider 去重、并发探针与按发起顺序收集。
async function collectStrictProbeCandidates(llm, model, parentSignal, reasoningEffort, timeoutMs) {
  const successes = []
  if (model === '' || typeof llm.listProviders !== 'function') return successes
  let listedProviders = []
  try {
    const listed = await withPlannerProbeDeadline(() => llm.listProviders(), parentSignal, timeoutMs)
    if (!(listed !== null && typeof listed === 'object' && listed.timeout === true) && Array.isArray(listed)) listedProviders = listed
  } catch (error) {
    if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
  }
  const candidates = uniqueProviderCandidates(listedProviders)
  const catalogs = new Map()
  function record(stage, id, outcomes) {
    for (let index = 0; index < stage.length; index += 1) {
      const candidate = stage[index]
      if (outcomes[index]) successes.push({ ...candidate, model: id })
    }
  }
  const exact = await probePlannerCandidates(llm, candidates, model, parentSignal, reasoningEffort, timeoutMs, (provider, ids) => catalogs.set(provider, ids))
  record(candidates, model, exact)
  if (successes.length > 0) return successes

  // 只在原样层完全失败后，用本轮已确认的目录选唯一变体；不重复查目录。
  const variant = uniqueCaseVariant([...catalogs.values()].flat(), model)
  if (variant !== undefined) {
    const variantProviders = candidates.filter((candidate) => catalogs.get(candidate.id)?.includes(variant))
    const checked = await probePlannerCandidates(llm, variantProviders, variant, parentSignal, reasoningEffort, timeoutMs)
    record(variantProviders, variant, checked)
  }
  return successes
}
// False/缺失/非法开关的单 provider 路径：只查父 provider 的 advisory 目录，
// 不枚举 provider，也不调用真实 prepareCall/stream 或严格 fallback probe。
async function resolvePlannerEntrySingleProvider(agent, parentSignal, timeoutMs) {
  throwIfRouteAborted(parentSignal)
  let provider
  let model
  let maxTokens
  try {
    const targetModel = getPlannerModel(agent)
    const parentSession = agent.session.header.parentSession
    if (typeof parentSession === 'string') {
      const agents = getAgents()
      let parent
      try {
        parent = agents !== undefined ? agents.get(parentSession) : undefined
      } catch (error) {
        parent = undefined
      }
      const pcfg = requestConfigSnapshot(parent)
      if (pcfg !== null) {
        provider = pcfg.provider
        model = pcfg.model
        maxTokens = pcfg.maxTokens
      }
    }
    if (targetModel !== '') {
      let catalog = { kind: 'no-llm' }
      const llm = getLlm()
      if (llm !== undefined && llm !== null && typeof llm.listModels === 'function') {
        try {
          const models = await listAdvisoryModels(llm, provider, parentSignal, timeoutMs)
          throwIfRouteAborted(parentSignal)
          const ids = catalogModelIds(models)
          catalog = ids.length === 0 ? { kind: 'empty' } : { kind: 'ok', ids }
        } catch (error) {
          throwIfRouteAborted(parentSignal)
          catalog = { kind: 'error' }
        }
      }
      const decision = decidePlannerModelUse(targetModel, provider, catalog)
      if (decision.use) {
        model = catalog.kind === 'ok' && provider !== undefined ? matchCatalogModelId(catalog.ids, targetModel) ?? targetModel : targetModel
      }
      if (decision.diag !== null) {
        try {
          const diagPath = getDiagPath(agent)
          if (typeof diagPath !== 'string' || diagPath === '') return { provider, model, maxTokens }
          appendFileSync(diagPath, JSON.stringify({
            ts: new Date().toISOString(),
            type: 'degrade',
            sessionId: agent.session !== undefined && agent.session !== null && agent.session.header !== undefined ? agent.session.header.id : '',
            provider: provider !== undefined ? provider : '',
            plannerModel: targetModel,
            decision: decision.diag,
            reason: decision.reason,
          }) + '\n', 'utf8')
        } catch (error) { /* 诊断落盘失败不影响解析 */ }
      }
    }
  } catch (error) {
    throwIfRouteAborted(parentSignal)
    // 旧兼容口径：解析异常保持已取到的值，不抛出。
  }
  return { provider, model, maxTokens }
}

// True 严格路径：新候选必须通过本次真实 OK probe；父路由为未单独探测的继承项。
async function resolvePlannerEntryStrict(agent, parentSignal, reasoningEffort, timeoutMs) {
  let provider
  let model
  let maxTokens
  const targetModel = getPlannerModel(agent)
  try {
    const parentSession = agent.session.header.parentSession
    if (typeof parentSession === 'string') {
      const agents = getAgents()
      let parent
      try {
        parent = agents !== undefined ? agents.get(parentSession) : undefined
      } catch (error) {
        parent = undefined
      }
      const pcfg = requestConfigSnapshot(parent)
      if (pcfg !== null) {
        provider = pcfg.provider
        model = pcfg.model
        maxTokens = pcfg.maxTokens
      }
    }
  } catch (error) {
    // 缺失/损坏的父配置在候选全失败时由固定 strict block 统一处理。
  }
  // 空串等于继承主会话：父 provider/model 即最终路由，直接短路，不做 provider 枚举
  // 与真实探针。父值不可用时保持原逻辑（不提前返回，PLANNER_BLOCKED_REASON 条件不变）。
  // 空串短路同样先响应中断，与 resolveOtherAgentEntryStrict 的空串短路保持一致。
  if (targetModel === '' && typeof provider === 'string' && provider !== '' && typeof model === 'string' && model !== '') {
    if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
    return { provider, model, maxTokens }
  }
  let llm
  try {
    llm = getLlm()
  } catch (error) {
    llm = undefined
  }
  if (llm === undefined || llm === null || typeof llm !== 'object') throw new Error(PLANNER_BLOCKED_REASON)

  const successes = await collectStrictProbeCandidates(llm, targetModel, parentSignal, reasoningEffort, timeoutMs)
  const sorted = sortPlannerCandidates(successes, provider)
  if (sorted.length > 0) return { provider: sorted[0].id, model: sorted[0].model, maxTokens }

  if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
  if (typeof provider !== 'string' || provider === '' || typeof model !== 'string' || model === '') throw new Error(PLANNER_BLOCKED_REASON)
  // 全败回退：力度取上层传入的 effectiveEffort（与 strict 探针同一值），不再硬取父档；空串由 index.js 决定不写入 selection。
  return { provider, model, maxTokens, reasoningEffort }
}

// 同一 Agent 复用路由决定，仅被取消的尝试可以重试。
function resolvePlannerEntry(agent, parentSignal, reasoningEffort) {
  return resolveCachedRoute(plannerModelCache, agent, parentSignal, () => {
    const timeoutMs = snapshotProbeTimeoutMs(agent)
    return getCrossProviderPlannerModel(agent)
      ? resolvePlannerEntryStrict(agent, parentSignal, reasoningEffort, timeoutMs)
      : resolvePlannerEntrySingleProvider(agent, parentSignal, timeoutMs)
  })
}

// 非 planner 路由来源：普通 child 保留直接父 maxTokens，probe 保留顶层来源 maxTokens；
// provider/model 的 fallback 始终取完整链路解析出的顶层主会话，链断裂不冒充中间 child。
function nonPlannerRouteSources(agent) {
  let agents
  try { agents = getAgents() } catch (error) { agents = undefined }
  return resolveAgentRouteSources(agent, agents)
}

function nonPlannerFallbackEntry(sources, probe) {
  if (sources === null || sources === undefined || sources.available !== true || sources.source === null || sources.direct === null) return null
  const tokenSource = probe ? sources.source : sources.direct
  return {
    provider: sources.source.provider,
    model: sources.source.model,
    maxTokens: tokenSource.maxTokens,
  }
}

// cross=false/缺失/非法：只对顶层主会话 provider 做 advisory listModels；不做真实探针。
async function resolveOtherAgentEntrySingleProvider(agent, parentSignal, probe, timeoutMs) {
  throwIfRouteAborted(parentSignal)
  const sources = nonPlannerRouteSources(agent)
  const fallback = nonPlannerFallbackEntry(sources, probe)
  const targetModel = getOtherAgentModel(agent)
  if (fallback === null || targetModel === '' || fallback.provider === undefined) return fallback || {}
  let llm
  try { llm = getLlm() } catch (error) { llm = undefined }
  if (llm === undefined || llm === null || typeof llm.listModels !== 'function') return fallback
  try {
    const models = await listAdvisoryModels(llm, fallback.provider, parentSignal, timeoutMs)
    throwIfRouteAborted(parentSignal)
    const model = matchCatalogModelId(catalogModelIds(models), targetModel)
    if (model !== undefined) return { ...fallback, model }
  } catch (error) {
    throwIfRouteAborted(parentSignal)
    // advisory 目录异常按要求静默回退顶层主会话。
  }
  return fallback
}

// cross=true：所有匹配 provider 并发（上限 PLANNER_PROBE_CONCURRENCY）完整 OK probe，
// 候选全部结束后按 planner 既有排序选择；继承的顶层路由不另做探针。
async function resolveOtherAgentEntryStrict(agent, parentSignal, probe, reasoningEffort, timeoutMs) {
  const sources = nonPlannerRouteSources(agent)
  const fallback = nonPlannerFallbackEntry(sources, probe)
  const targetModel = getOtherAgentModel(agent)
  if (fallback === null) {
    if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
    throw new Error(NON_PLANNER_BLOCKED_REASON)
  }
  // 空串等于继承主会话：父 fallback 即最终路由，零网络零探针（与单 provider 路径的空串语义对齐）。
  if (targetModel === '' && fallback.provider !== undefined) {
    if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
    return fallback
  }
  if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
  let llm
  try { llm = getLlm() } catch (error) { llm = undefined }
  if (llm === undefined || llm === null || typeof llm !== 'object') {
    throw new Error(NON_PLANNER_BLOCKED_REASON)
  }
  const successes = await collectStrictProbeCandidates(llm, targetModel, parentSignal, reasoningEffort, timeoutMs)
  const sorted = sortPlannerCandidates(successes, fallback.provider)
  if (sorted.length > 0) return { ...fallback, provider: sorted[0].id, model: sorted[0].model }
  if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
  if (fallback.provider === undefined || fallback.model === undefined) throw new Error(NON_PLANNER_BLOCKED_REASON)
  // 全败回退：力度取上层传入的 effectiveEffort（与 strict 探针同一值），不再硬取 sources.source.reasoningEffort。
  return { ...fallback, reasoningEffort }
}

// 与 planner 同样处理取消，但不共享不同角色的缓存。
function resolveOtherAgentEntry(agent, parentSignal, probe, reasoningEffort) {
  return resolveCachedRoute(otherAgentModelCache, agent, parentSignal, () => {
    const timeoutMs = snapshotProbeTimeoutMs(agent)
    return getCrossProviderPlannerModel(agent)
      ? resolveOtherAgentEntryStrict(agent, parentSignal, probe, reasoningEffort, timeoutMs)
      : resolveOtherAgentEntrySingleProvider(agent, parentSignal, probe, timeoutMs)
  })
}

// 验收者使用规划者目标，但绝不和其他 Agent 共享探针结果。
const reviewerRouteByAgent = new WeakMap()

async function resolveReviewerEntry(agent, parentSignal, reasoningEffort) {
  throwIfRouteAborted(parentSignal)
  const sources = nonPlannerRouteSources(agent)
  const fallback = nonPlannerFallbackEntry(sources, false)
  if (getPlannerModel(agent) === '') return fallback || {}
  const crossProvider = getCrossProviderPlannerModel(agent)
  const ownerSignal = parentSignal ?? undefined
  let state = reviewerRouteByAgent.get(agent)
  if (state === undefined) {
    state = { pending: new Map(), settled: undefined }
    reviewerRouteByAgent.set(agent, state)
  }
  if (state.settled !== undefined) return state.settled
  function removePending(pending) {
    if (state.pending.get(ownerSignal) === pending) state.pending.delete(ownerSignal)
  }
  const cached = state.pending.get(ownerSignal)
  if (cached !== undefined) return awaitRoutePending(cached, parentSignal, () => removePending(cached))
  // 保持普通异常的旧兜底；正常候选全败返回上层传入的 effectiveEffort。
  const timeoutMs = snapshotProbeTimeoutMs(agent)
  const pending = (crossProvider
    ? resolvePlannerEntryStrict(agent, ownerSignal, reasoningEffort, timeoutMs)
    : resolvePlannerEntrySingleProvider(agent, ownerSignal, timeoutMs)
  ).then((entry) => {
    throwIfRouteAborted(ownerSignal)
    return {
      provider: entry.provider,
      model: entry.model,
      maxTokens: fallback !== null ? fallback.maxTokens : entry.maxTokens,
      ...(Object.hasOwn(entry, 'reasoningEffort') ? { reasoningEffort: entry.reasoningEffort } : {}),
    }
  }).catch(() => {
    throwIfRouteAborted(ownerSignal)
    return fallback || {}
  })
  state.pending.set(ownerSignal, pending)
  pending.then((entry) => {
    if (state.pending.get(ownerSignal) !== pending) return
    removePending(pending)
    if (!ownerSignal?.aborted && state.settled === undefined) state.settled = entry
  }, () => removePending(pending))
  return awaitRoutePending(pending, parentSignal, () => removePending(pending))
}
  return { resolvePlannerEntry, resolveOtherAgentEntry, resolveReviewerEntry }
}
