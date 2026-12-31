// planner 与非 planner child 的模型路由。
// 纯 helper 重新导出供测试；createModelRouting 持有每次 apply 的 WeakMap 缓存和
// 延迟 host/config getter，避免 Agent 结果跨插件实例；模块不 import index.js，
// 会话分类统一来自 agent-session.js。
import { appendFileSync } from 'node:fs'
import { userMessageOf } from './host/llm-message.js'
import { readMainModelSelection, preflightResolvedModelSelection } from './host/model-selection.js'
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

// 历史请求快照供原额度判断使用；创建期的当前模型选择单独沿父链读取。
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

// 创建期只在确认顶层后读取当前组合；父链上没有请求头的中间会话不妨碍上溯。
function readStartupRouteSources(agent, agents) {
  const header = agent?.session?.header
  let parentId = header?.parentSession
  const visited = new Set([header?.id])
  let direct = null
  while (typeof parentId === 'string' && parentId !== '' && !visited.has(parentId)) {
    visited.add(parentId)
    const parent = agentFromRegistry(agents, parentId)
    const parentHeader = parent?.session?.header
    if (!parentHeader || parentHeader.id !== parentId) break
    if (visited.size === 2) direct = requestConfigSnapshot(parent)
    parentId = parentHeader.parentSession
    if (parentId !== undefined) continue
    if (isSubagentChild(parent)) break
    const selection = readMainModelSelection(parent)
    const top = visited.size === 2 ? direct : requestConfigSnapshot(parent)
    return { direct, source: selection === null ? null : { ...selection, maxTokens: top?.maxTokens } }
  }
  return { direct, source: null }
}

// 历史快照入口供正式请求的额度逻辑使用，保留原读法。
export function resolveAgentRouteSources(agent, agents, preferTopCurrentSelection = false) {
  const header = agent?.session?.header
  const parentSession = header?.parentSession
  if (typeof parentSession !== 'string') return { available: false, complete: false, direct: null, source: null }
  const parent = agentFromRegistry(agents, parentSession)
  const directParentSnapshot = requestConfigSnapshot(parent)
  if (preferTopCurrentSelection ? !parent?.session?.header : directParentSnapshot === null) {
    return { available: false, complete: false, direct: null, source: null }
  }
  let chainSnapshot = directParentSnapshot
  let current = parent
  let complete = true
  let depth = 0
  // header-only 判定足够识别宿主子会话；断链不把中间 child 当主会话。
  while (isSubagentChild(current, [])) {
    const upId = current?.session?.header?.parentSession
    if (typeof upId !== 'string') { complete = false; break }
    const up = agentFromRegistry(agents, upId)
    if (up === undefined) { complete = false; break }
    const ancestorSnapshot = requestConfigSnapshot(up)
    if (preferTopCurrentSelection ? !up?.session?.header : ancestorSnapshot === null) { complete = false; break }
    current = up
    chainSnapshot = ancestorSnapshot
    depth += 1
    if (depth >= 8) { complete = false; break }
  }
  if (complete && preferTopCurrentSelection) {
    const selection = readMainModelSelection(current)
    chainSnapshot = selection === null ? null : { ...selection, maxTokens: chainSnapshot?.maxTokens }
  }
  return { available: true, complete, direct: directParentSnapshot, source: complete ? chainSnapshot : null }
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

// 主 provider 目录只证明目标模型可选，不证明推理等级。查询失败与实际未命中分别记因。
export function decidePlannerModelUse(plannerModel, provider, catalog) {
  const configured = typeof plannerModel === 'string' ? plannerModel : ''
  if (configured === '') return { use: false, degraded: false, diag: null, reason: 'empty-config' }
  if (typeof provider !== 'string' || provider === '') return { use: false, degraded: true, diag: 'inherit-parent', reason: 'no-provider' }
  const kind = typeof catalog?.kind === 'string' ? catalog.kind : 'no-llm'
  if (kind === 'ok') {
    const ids = Array.isArray(catalog.ids) ? catalog.ids : []
    if (matchCatalogModelId(ids, configured) !== undefined) return { use: true, degraded: false, diag: null, reason: 'catalog-hit' }
    return { use: false, degraded: true, diag: 'inherit-parent', reason: 'catalog-miss' }
  }
  const reason = kind === 'empty' ? 'catalog-empty' : kind === 'error' ? 'catalog-error' : 'catalog-unavailable'
  return { use: false, degraded: true, diag: 'inherit-parent', reason }
}

// 兼容旧默认导出；实际计时用选路尝试冻结的值。
const probeTimeoutSetting = getSettingDefinition('modelProbeTimeoutSeconds')
export const PLANNER_PROBE_TIMEOUT_MS = DEFAULT_SETTINGS.modelProbeTimeoutSeconds * 1000
// 跨提供商严格探针的并发上限：按选用优先级启动，胜者确定后不再补位。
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

// 输入已经按优先级排序。只推进连续已失败的前缀，碰到通过者就定胜。
// 每个已启动探针保留自己的超时与父级取消；其晚到结果不再参与调度。
function probePlannerCandidates(llm, candidates, model, parentSignal, reasoningEffort, timeoutMs, onCatalog) {
  if (candidates.length === 0) return Promise.resolve(null)
  return new Promise((resolve, reject) => {
    const outcomes = new Array(candidates.length)
    let next = 0
    let first = 0
    let decided = false
    function launch() {
      const index = next++
      const candidate = candidates[index]
      probePlannerRoute(llm, candidate.id, model, parentSignal, reasoningEffort, timeoutMs, onCatalog !== undefined, onCatalog).then((passed) => {
        if (decided) return
        outcomes[index] = passed
        while (outcomes[first] === false) first += 1
        if (outcomes[first] === true || first === candidates.length) {
          decided = true
          resolve(first === candidates.length ? null : { ...candidates[first], model })
        } else if (next < candidates.length) {
          launch()
        }
      }, (error) => {
        if (decided) return
        decided = true
        reject(error)
      })
    }
    const width = Math.min(PLANNER_PROBE_CONCURRENCY, candidates.length)
    for (let index = 0; index < width; index += 1) launch()
  })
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

// 原样阶段和唯一变体阶段共用同一提供商优先级。
async function collectStrictProbeCandidates(llm, model, parentSignal, reasoningEffort, timeoutMs, mainProvider) {
  if (model === '' || typeof llm.listProviders !== 'function') return null
  let listedProviders = []
  try {
    const listed = await withPlannerProbeDeadline(() => llm.listProviders(), parentSignal, timeoutMs)
    if (!(listed !== null && typeof listed === 'object' && listed.timeout === true) && Array.isArray(listed)) listedProviders = listed
  } catch (error) {
    if (parentSignal !== undefined && parentSignal !== null && parentSignal.aborted) throw plannerAbortError(parentSignal)
  }
  const candidates = sortPlannerCandidates(uniqueProviderCandidates(listedProviders), mainProvider)
  const catalogs = new Map()
  const exact = await probePlannerCandidates(llm, candidates, model, parentSignal, reasoningEffort, timeoutMs, (provider, ids) => catalogs.set(provider, ids))
  if (exact !== null) return exact

  // 只在原样层完全失败后，用本轮已确认的目录选唯一变体；不重复查目录。
  const variant = uniqueCaseVariant([...catalogs.values()].flat(), model)
  if (variant === undefined) return null
  const variantProviders = candidates.filter((candidate) => catalogs.get(candidate.id)?.includes(variant))
  return probePlannerCandidates(llm, variantProviders, variant, parentSignal, reasoningEffort, timeoutMs)
}
// 单 provider 路径：独立补空，在主 provider 核实改动的组合；不发生成请求。
async function resolveEntrySingleProvider(agent, parentSignal, probe, targetModel, configuredRoleEffort, timeoutMs) {
  throwIfRouteAborted(parentSignal)
  const fallback = startupFallbackEntry(startupRouteSources(agent), probe)
  if (fallback === null) return {}
  const requestedModel = targetModel || fallback.model
  const candidateEffort = configuredRoleEffort || fallback.reasoningEffort
  if (requestedModel === fallback.model && candidateEffort === fallback.reasoningEffort) return fallback
  const { provider } = fallback
  let reason
  try {
    const llm = getLlm()
    const checked = await withPlannerProbeDeadline(async (signal) => {
      let model = requestedModel
      if (model !== fallback.model) {
        let catalog = { kind: 'no-llm' }
        if (typeof llm?.listModels === 'function') {
          try {
            const ids = catalogModelIds(await llm.listModels(provider))
            signal.throwIfAborted()
            catalog = ids.length === 0 ? { kind: 'empty' } : { kind: 'ok', ids }
          } catch {
            signal.throwIfAborted()
            catalog = { kind: 'error' }
          }
        }
        const decision = decidePlannerModelUse(model, provider, catalog)
        if (!decision.use) return { reason: decision.reason }
        model = matchCatalogModelId(catalog.ids, model)
      }
      const selection = { provider, model, ...(candidateEffort === '' ? {} : { reasoningEffort: candidateEffort }) }
      const status = await preflightResolvedModelSelection(llm, selection, signal)
      if (status === 'accepted') return { entry: { ...fallback, model, reasoningEffort: candidateEffort } }
      return { reason: status === 'unsupported' ? 'effort-unsupported' : 'preflight-unavailable' }
    }, parentSignal, timeoutMs)
    throwIfRouteAborted(parentSignal)
    if (checked.entry !== undefined) return checked.entry
    reason = checked.timeout === true ? 'preflight-timeout' : checked.reason
  } catch {
    throwIfRouteAborted(parentSignal)
    reason = 'preflight-unavailable'
  }
  try {
    const diagPath = getDiagPath(agent)
    if (typeof diagPath === 'string' && diagPath !== '') {
      appendFileSync(diagPath, JSON.stringify({
        ts: new Date().toISOString(), type: 'degrade', sessionId: agent?.session?.header?.id ?? '',
        provider, plannerModel: targetModel, decision: 'inherit-parent', reason,
      }) + '\n', 'utf8')
    }
  } catch { /* 诊断落盘失败不影响回退。 */ }
  return fallback
}

// 严格规划路由：候选档位用于验证，继承时直接采用顶层当前组合。
async function resolvePlannerEntryStrict(agent, parentSignal, reasoningEffort, timeoutMs, sources = startupRouteSources(agent)) {
  throwIfRouteAborted(parentSignal)
  const fallback = startupFallbackEntry(sources, false)
  const targetModel = getPlannerModel(agent)
  if (targetModel === '' && fallback !== null) return fallback
  let llm
  try {
    llm = getLlm()
  } catch (error) {
    llm = undefined
  }
  if (llm === undefined || llm === null || typeof llm !== 'object') throw new Error(PLANNER_BLOCKED_REASON)

  const winner = await collectStrictProbeCandidates(llm, targetModel, parentSignal, reasoningEffort, timeoutMs, fallback?.provider)
  throwIfRouteAborted(parentSignal)
  if (winner !== null) return { provider: winner.id, model: winner.model, maxTokens: sources.direct?.maxTokens, reasoningEffort }
  if (fallback === null) throw new Error(PLANNER_BLOCKED_REASON)
  return fallback
}

// 同一 Agent 复用路由决定，仅被取消的尝试可以重试。
function resolvePlannerEntry(agent, parentSignal, effectiveEffort, configuredRoleEffort = effectiveEffort, crossProvider) {
  return resolveCachedRoute(plannerModelCache, agent, parentSignal, () => {
    const timeoutMs = snapshotProbeTimeoutMs(agent)
    return (crossProvider ?? getCrossProviderPlannerModel(agent))
      ? resolvePlannerEntryStrict(agent, parentSignal, effectiveEffort, timeoutMs)
      : resolveEntrySingleProvider(agent, parentSignal, false, getPlannerModel(agent), configuredRoleEffort, timeoutMs)
  })
}

function startupRouteSources(agent) {
  let agents
  try { agents = getAgents() } catch (error) { agents = undefined }
  return readStartupRouteSources(agent, agents)
}

// 模型三元组统一取顶层；额度仍是探查者取顶层、其他角色取直接父。
function startupFallbackEntry({ source, direct }, probe) {
  if (source === null) return null
  return { ...source, maxTokens: probe ? source.maxTokens : direct?.maxTokens }
}


// 跨提供商时按顶层基准排候选；整组继承顶层当前路由不另做探针。
async function resolveOtherAgentEntryStrict(agent, parentSignal, probe, reasoningEffort, timeoutMs) {
  throwIfRouteAborted(parentSignal)
  const fallback = startupFallbackEntry(startupRouteSources(agent), probe)
  const targetModel = getOtherAgentModel(agent)
  if (fallback === null) throw new Error(NON_PLANNER_BLOCKED_REASON)
  if (targetModel === '') return fallback
  let llm
  try { llm = getLlm() } catch (error) { llm = undefined }
  if (llm === undefined || llm === null || typeof llm !== 'object') {
    throw new Error(NON_PLANNER_BLOCKED_REASON)
  }
  const winner = await collectStrictProbeCandidates(llm, targetModel, parentSignal, reasoningEffort, timeoutMs, fallback.provider)
  throwIfRouteAborted(parentSignal)
  return winner === null ? fallback : { ...fallback, provider: winner.id, model: winner.model, reasoningEffort }
}

// 与 planner 同样处理取消，但不共享不同角色的缓存。
function resolveOtherAgentEntry(agent, parentSignal, probe, effectiveEffort, configuredRoleEffort = effectiveEffort, crossProvider) {
  return resolveCachedRoute(otherAgentModelCache, agent, parentSignal, () => {
    const timeoutMs = snapshotProbeTimeoutMs(agent)
    return (crossProvider ?? getCrossProviderPlannerModel(agent))
      ? resolveOtherAgentEntryStrict(agent, parentSignal, probe, effectiveEffort, timeoutMs)
      : resolveEntrySingleProvider(agent, parentSignal, probe, getOtherAgentModel(agent), configuredRoleEffort, timeoutMs)
  })
}

// 验收者使用规划者目标，但绝不和其他 Agent 共享探针结果。
const reviewerRouteByAgent = new WeakMap()

async function resolveReviewerEntry(agent, parentSignal, effectiveEffort, configuredRoleEffort = effectiveEffort, configuredCrossProvider) {
  throwIfRouteAborted(parentSignal)
  const crossProvider = configuredCrossProvider ?? getCrossProviderPlannerModel(agent)
  if (crossProvider && getPlannerModel(agent) === '') return startupFallbackEntry(startupRouteSources(agent), false) || {}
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
  // 同一尝试只读一次顶层路由；验收者不共享规划者的探针与缓存。
  const sources = crossProvider ? startupRouteSources(agent) : null
  const fallback = sources === null ? null : startupFallbackEntry(sources, false)
  const timeoutMs = snapshotProbeTimeoutMs(agent)
  const pending = (crossProvider
    ? resolvePlannerEntryStrict(agent, ownerSignal, effectiveEffort, timeoutMs, sources)
    : resolveEntrySingleProvider(agent, ownerSignal, false, getPlannerModel(agent), configuredRoleEffort, timeoutMs)
  ).then((entry) => {
    throwIfRouteAborted(ownerSignal)
    return entry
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
