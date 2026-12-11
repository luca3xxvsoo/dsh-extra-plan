// dsh-extra-plan 工具面（tools 服务方法面）访问适配器。
// 本文件是 tools 方法面的唯一访问点：register／schemas／definitions／view／restrict 五个方法名只在此出现一次，
// 其它模块一律经本模块常量与包装函数取用，不写字面量 tools.<方法> 的直呼。
// 批内归属（B4 已完成）：B4 只迁移了 lib/agent-runtime.js（schemas）与 lib/runtime-lifecycle.js（register）；
// B5 已迁移 index.js 的 register/view/restrict，B6 已迁移 lib/assembly-presentation.js 的 definitions/schemas，
// 两处都直接复用本适配器：本文件是这五个方法名的唯一出现处，不得再新开第二个工具面访问点，
// 也不得在本文件之外重新出现这些方法名。
// 边界（B4-1）：不 import 宿主官方 SDK 包（无任何外部依赖）；不写盘；不 spawn；不做业务判定——
// 注册是否应当发生、注册顺序、when 相位屏蔽、重名（already registered）与永久/可重试错误分类、
// restrict 的 allow／deny 语义与 disposer 释放时机全部留在调用方；本模块只提供事实取用、原样透传与能力探测。
// 服务读取语义沿用迁移前三个调用点的防御式取数（lib/agent-runtime.js、lib/runtime-lifecycle.js 已迁走，
// index.js 的对应代码在 BUG-1 restrict 改造中已迁走，行号不再维护）：作用域缺失／get 不存在／get 抛错 → undefined，绝不因此抛出。
//
// 降级值总表（服务缺失或方法缺失时，一律不抛错）：
//   registerTool         → { ok: false, reason: 'no-service' | 'no-method', value: undefined, error: null }
//   toolSchemas          → undefined
//   toolDefinitions      → undefined
//   toolView             → null
//   restrictableNamesOf  → null
//   restrictTools        → null（仅「服务/方法缺失」降级；宿主 restrict 自身的抛出原样上抛，见该函数注释）
// 宿主方法自身抛出的处理：register 折叠为 { ok: false, reason: 'threw', error }（保留原始 error 供调用方分类）；
// schemas／definitions／view 折叠为 undefined／null（与迁移前调用点 try/catch 的净效果一致）；
// restrict 不折叠（index.js 的 arm-failed 分支需要原始 error.message）。

import { SERVICES, serviceGet } from './services.js'

// 方法名常量表（5 项，顺序 = 派遣说明列举顺序）：新增方法只在此登记一次，别处一律经常量取用。
export const TOOLS_METHODS = Object.freeze({
  register: 'register',
  schemas: 'schemas',
  definitions: 'definitions',
  view: 'view',
  restrict: 'restrict',
})

// 方法名清单与计数：供能力探测与只读复核使用，禁止在别处再列一遍。
export const TOOLS_METHOD_KEYS = Object.freeze([
  TOOLS_METHODS.register,
  TOOLS_METHODS.schemas,
  TOOLS_METHODS.definitions,
  TOOLS_METHODS.view,
  TOOLS_METHODS.restrict,
])
export const TOOLS_METHOD_COUNT = TOOLS_METHOD_KEYS.length

// 作用域 → 工具服务解析（唯一入口）。入参接受迁移前的两种形态：
//   agent（持有 ctx，等价迁移前 index.js／lib/agent-runtime.js／lib/runtime-lifecycle.js 的防御式取数，行号不在此维护）；
//   ctx（持有 get，等价 ctx.get('tools')）。
// options.scopeProperty === true 时额外复刻迁移前 index.js 的「先读 ctx.tools 属性、再回落 get」口径
// （B5 已迁移 index.js 且未启用该选项，全库仅本文件使用；缺省只走 get，保持本批两个消费方的既有语义）。
// 服务未注入、get 不存在、get 抛错均折叠为 undefined；本函数不判定「可用/不可用」对应的分支与文案。
export function toolsServiceOf(scope, options = {}) {
  if (scope === undefined || scope === null) return undefined
  try {
    const scoped = scope.ctx !== undefined && scope.ctx !== null && typeof scope.ctx.get === 'function' ? scope.ctx : scope
    if (options.scopeProperty === true) {
      const direct = scoped.tools
      if (direct !== undefined && direct !== null) return direct
    }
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

// 能力探测（汇总）：present = 服务是否取到；available／missing 按 TOOLS_METHOD_KEYS 顺序分列方法名。
export function toolsCapability(scope) {
  const registry = toolsServiceOf(scope)
  const available = []
  const missing = []
  for (const method of TOOLS_METHOD_KEYS) {
    if (typeof method === 'string' && method !== '' && registry !== undefined && typeof registry[method] === 'function') available.push(method)
    else missing.push(method)
  }
  return { present: registry !== undefined, available, missing }
}

// 能力探测（单方法）：等价 typeof tools[method] === 'function'，服务缺失时为 false。
export function hasToolsMethod(scope, method) {
  const registry = toolsServiceOf(scope)
  return typeof method === 'string' && method !== '' && registry !== undefined && typeof registry[method] === 'function'
}

// 能力探测（缺方法清单）：供调用方按原分支逐方法降级。
export function missingToolsMethods(scope) {
  return toolsCapability(scope).missing
}

// 注册取用（register）：定义对象与第二参（含 { when } 相位对象）原样透传——
// 本函数不构造相位、不再判断是否该注册、不处理「重名／永久错误／可重试错误」，分类全部留给调用方。
// 返回 { ok, reason, value, error }：ok 为 true 时 value 是宿主返回值；失败时 error 保留原始抛出对象
// （调用方仍可用 instanceof Error、error.name、message.includes(...) 与迁移前完全一致的方式分类）。
export function registerTool(scope, definition, registerOptions) {
  const registry = toolsServiceOf(scope)
  if (registry === undefined) return { ok: false, reason: 'no-service', value: undefined, error: null }
  const register = methodOf(registry, TOOLS_METHODS.register)
  if (register === null) return { ok: false, reason: 'no-method', value: undefined, error: null }
  try {
    return { ok: true, reason: 'ok', value: register(definition, registerOptions), error: null }
  } catch (error) {
    return { ok: false, reason: 'threw', value: undefined, error }
  }
}

// 工具契约取用（schemas）：宿主 tools.schemas(agent) 的数组结果原样返回（不拷贝、不裁剪、不排序）；
// 非数组或抛出折叠为 undefined——与迁移前 lib/agent-runtime.js:80-85 及装配层 try/catch 的净效果一致。
export function toolSchemas(scope) {
  const registry = toolsServiceOf(scope)
  const schemas = methodOf(registry, TOOLS_METHODS.schemas)
  if (schemas === null) return undefined
  try {
    const value = schemas(scope)
    return Array.isArray(value) ? value : undefined
  } catch (error) {
    return undefined
  }
}

// SDK 定义取用（definitions）：宿主 tools.definitions(agent) 的数组结果原样返回；非数组或抛出折叠为 undefined。
export function toolDefinitions(scope) {
  const registry = toolsServiceOf(scope)
  const definitions = methodOf(registry, TOOLS_METHODS.definitions)
  if (definitions === null) return undefined
  try {
    const value = definitions(scope)
    return Array.isArray(value) ? value : undefined
  } catch (error) {
    return undefined
  }
}

// 视图取用（view）：返回宿主视图对象（含 restrictableNames）或 null；缺失／非对象／抛出均折叠为 null。
export function toolView(scope) {
  const registry = toolsServiceOf(scope)
  const view = methodOf(registry, TOOLS_METHODS.view)
  if (view === null) return null
  try {
    const value = view(scope)
    return value !== undefined && value !== null && typeof value === 'object' ? value : null
  } catch (error) {
    return null
  }
}

// 可收窄名快照（等价迁移前 index.js 的 restrictableNamesOf 口径，行号不再维护）：view(agent).restrictableNames 为 Set 时返回，
// 其余（含 view 不可得、非 Set）一律 null——调用方据此按「名单无法校验」处理，不在本文件内做裁剪决策。
export function restrictableNamesOf(scope) {
  const view = toolView(scope)
  const names = view !== null ? view.restrictableNames : undefined
  return names instanceof Set ? names : null
}

// 工具面裁剪（restrict）：filter（{ allow } 或 { deny }）原样透传——不读取、不拷贝、不求交、不重排名单内容；
// 返回值（宿主 disposer）原样交调用方，本函数不调用、不记录、不释放。
// 降级：服务或 restrict 方法缺失 → null（不抛错）。宿主 restrict 自身的抛出（空 filter、未知名等）原样上抛，
// 由调用方既有的 try/catch 与 arm-failed 诊断处理（迁移前 index.js 的 armToolRestriction 口径，行号不再维护），本函数不吞错。
export function restrictTools(scope, filter) {
  const registry = toolsServiceOf(scope)
  const restrict = methodOf(registry, TOOLS_METHODS.restrict)
  if (restrict === null) return null
  return restrict(filter)
}
