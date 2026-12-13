// dsh-extra-plan 工具面（tools 服务方法面）访问适配器。
// 本文件是 tools 公开方法面的唯一访问点：include／restrict 两个方法名只在此出现一次，
// 其它模块一律经本模块常量与包装函数取用，不写字面量 tools.<方法> 的直呼。
// 本文件是这两个方法名的唯一出现处，不得再新开第二个工具面访问点，也不得在本文件之外重新出现这些方法名。
// 宿主另有两条内部取数通路（registrations.getAll／names）不是公开方法：只在本文件内私有常量出现，
// 不进 TOOLS_METHOD_KEYS（见「宿主取数通路」注释）。
// 边界：不 import 宿主官方 SDK 包（无任何外部依赖）；不写盘；不 spawn；不做业务判定——
// 是否 include、include 的顺序与失败分类（重名、inclusion cycle 等）、restrict 的 allow／deny 语义
// 与 disposer 释放时机全部留在调用方；本模块只提供事实取用、原样透传与能力探测。
// 服务读取语义：作用域缺失／get 不存在／get 抛错 → undefined，绝不因此抛出。
//
// 降级值总表（服务缺失或方法缺失时，一律不抛错）：
//   includeRegistry      → { ok: false, reason: 'no-service' | 'no-method', value: undefined, error: null }
//   toolSchemas          → undefined
//   toolDefinitions      → undefined
//   restrictableNamesOf  → null
//   restrictTools        → null（仅「服务/方法缺失」降级；宿主 restrict 自身的抛出原样上抛，见该函数注释）
// 宿主方法自身抛出的处理：include 折叠为 { ok: false, reason: 'threw', error }（保留原始 error 供调用方分类）；
// 取数通路（registrations.getAll／names）折叠为 undefined／null（等价调用点 try/catch 的净效果）；
// restrict 不折叠（index.js 的 arm-failed 分支需要原始 error.message）。

import { SERVICES, serviceGet } from './services.js'

// 方法名常量表（2 项，顺序 = 派遣说明列举顺序）：
// 新增方法只在此登记一次，别处一律经常量取用。
export const TOOLS_METHODS = Object.freeze({
  include: 'include',
  restrict: 'restrict',
})

// 方法名清单与计数：供只读复核使用，禁止在别处再列一遍；计数恒由本清单长度推导。
export const TOOLS_METHOD_KEYS = Object.freeze([
  TOOLS_METHODS.include,
  TOOLS_METHODS.restrict,
])
export const TOOLS_METHOD_COUNT = TOOLS_METHOD_KEYS.length

// 宿主取数通路（宿主内部形状，不进方法名常量表）：公开方法表之外，两条数据源仍在宿主内部，且分属两侧语义：
//   registrations：宿主 tools 服务自持有的取数对象字段（{ get: (name, scope), getAll: (scope) }，箭头函数自绑），
//                  getAll(scope) 等价 listToolCandidates(visible(scope)) → restriction 之后的定义列表；
//   names：宿主原型方法 names(scope) → { restrictable, known }，restrictable 在 admits() 过滤之前无条件收集
//          → restriction 之前的可收窄名集（已被 deny 的名仍在其中）。
// 两者是两条不同数据源，分别只服务 toolSchemas／toolDefinitions（之后）与 restrictableNamesOf（之前），不得互换。
const HOST_REGISTRATIONS_FIELD = 'registrations'
const HOST_NAMES_METHOD = 'names'

// registrations.getAll 取用：服务、字段或方法缺失一律返回 null；
// 取到则绑定到 registrations 对象本身（宿主实现为箭头函数自绑，bind 无副作用）。
function registrationsListOf(registry) {
  if (registry === undefined || registry === null) return null
  const registrations = registry[HOST_REGISTRATIONS_FIELD]
  if (registrations === undefined || registrations === null || typeof registrations !== 'object') return null
  return typeof registrations.getAll === 'function' ? registrations.getAll.bind(registrations) : null
}

// restriction 之后的定义列表：只经 registrations.getAll(scope)；不可用、非数组或抛出均折叠为 undefined。
function registeredDefinitionsOf(registry, scope) {
  const list = registrationsListOf(registry)
  if (list === null) return undefined
  try {
    const value = list(scope)
    return Array.isArray(value) ? value : undefined
  } catch (error) {
    return undefined
  }
}

// restriction 之前的可收窄名集：只经 names(scope).restrictable（须为 Set）；不可用、非对象或非 Set 折叠为 null。
function namesRestrictableOf(registry, scope) {
  const names = methodOf(registry, HOST_NAMES_METHOD)
  if (names === null) return null
  try {
    const snapshot = names(scope)
    const restrictable = snapshot !== null && typeof snapshot === 'object' ? snapshot.restrictable : undefined
    return restrictable instanceof Set ? restrictable : null
  } catch (error) {
    return null
  }
}

// 作用域 → 工具服务解析（唯一入口）。入参接受两种形态：
//   agent（持有 ctx，取数对其 ctx 做防御式读取）；
//   ctx（持有 get，等价 ctx.get('tools')）。
// 服务未注入、get 不存在、get 抛错均折叠为 undefined；本函数不判定「可用/不可用」对应的分支与文案。
export function toolsServiceOf(scope) {
  if (scope === undefined || scope === null) return undefined
  try {
    const scoped = scope.ctx !== undefined && scope.ctx !== null && typeof scope.ctx.get === 'function' ? scope.ctx : scope
    if (typeof scoped.get !== 'function') return undefined
    const tools = serviceGet(scoped, SERVICES.tools)
    return tools === undefined || tools === null ? undefined : tools
  } catch (error) {
    return undefined
  }
}

// 方法取用：只判「存在且为函数」，返回绑定到服务句柄的函数；不可用返回 null（不替调用方决定分支）。
function methodOf(registry, method) {
  if (registry === undefined || registry === null) return null
  return typeof registry[method] === 'function' ? registry[method].bind(registry) : null
}

// 能力探测（单方法）：等价 typeof tools[method] === 'function'，服务缺失时为 false。
export function hasToolsMethod(scope, method) {
  const registry = toolsServiceOf(scope)
  return typeof method === 'string' && method !== '' && registry !== undefined && typeof registry[method] === 'function'
}

// 工具契约取用：只经 registrations.getAll(scope)——restriction 之后的定义列表（与 toolDefinitions 同源），
// 数组结果原样返回（不拷贝、不裁剪、不排序）；取不到折叠为 undefined，本函数不抛错。
export function toolSchemas(scope) {
  const registry = toolsServiceOf(scope)
  return registeredDefinitionsOf(registry, scope)
}

// SDK 定义取用：与 toolSchemas 同一取数通路与同一折叠口径（restriction 之后的定义列表）；
// 取不到折叠为 undefined，本函数不抛错。
export function toolDefinitions(scope) {
  const registry = toolsServiceOf(scope)
  return registeredDefinitionsOf(registry, scope)
}

// 可收窄名快照（restriction 之前语义）：只经 names(scope).restrictable 取数——
// 该集在 admits() 过滤之前收集，故已被 deny 的名仍在此集；取不到返回 null——调用方据此按「名单无法校验」处理，
// 不在本文件内做裁剪决策。
// 数据源不得与 toolSchemas／toolDefinitions 混用（那两者是 restriction 之后）：否则 deny 闸门会把已被 deny 的
// 名判成不可收窄而整次跳过 arm，静默失效。
export function restrictableNamesOf(scope) {
  const registry = toolsServiceOf(scope)
  return namesRestrictableOf(registry, scope)
}

// 工具面裁剪（restrict）：filter（{ allow } 或 { deny }）原样透传——不读取、不拷贝、不求交、不重排名单内容；
// 返回值（宿主 disposer）原样交调用方，本函数不调用、不记录、不释放。
// 降级：服务或 restrict 方法缺失 → null（不抛错）。宿主 restrict 自身的抛出（空 filter、未知名等）原样上抛，
// 由调用方既有的 try/catch 与 arm-failed 诊断处理（见 index.js 的 armToolRestriction），本函数不吞错。
export function restrictTools(scope, filter) {
  const registry = toolsServiceOf(scope)
  const restrict = methodOf(registry, TOOLS_METHODS.restrict)
  if (restrict === null) return null
  return restrict(filter)
}

// 收编取用（include）：把自建工具子集 registry（lib/host/tool-subset.js 的 createToolSubset 结果）原样交给
// 宿主 tools.include 收编；本函数不判断该不该 include、不调 disposer、不重试、不改写 registry 形状。
// 返回 { ok, reason, value, error }：ok 为 true 时 value 是宿主返回的幂等 disposer；服务缺失 → no-service；
// include 方法缺失 → no-method；宿主抛出（重名冲突、inclusion cycle 等）→ 折叠为 { ok: false, reason: 'threw', error }，不向上抛。
export function includeRegistry(scope, registry) {
  const service = toolsServiceOf(scope)
  if (service === undefined) return { ok: false, reason: 'no-service', value: undefined, error: null }
  const include = methodOf(service, TOOLS_METHODS.include)
  if (include === null) return { ok: false, reason: 'no-method', value: undefined, error: null }
  try {
    return { ok: true, reason: 'ok', value: include(registry), error: null }
  } catch (error) {
    return { ok: false, reason: 'threw', value: undefined, error }
  }
}
