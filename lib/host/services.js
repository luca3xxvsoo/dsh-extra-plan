// dsh-extra-plan 宿主服务访问适配器（服务键的唯一真源）。
// 15 个服务键只在此定义一次；其它模块一律经本模块常量与 getter 取用，不写字面 ctx.get('<服务名>')。
// 边界（B2-1）：不 import 宿主官方 SDK 包（无任何外部依赖）；不写盘；不 spawn；不做业务判定——
// 降级分支的触发条件、缺失告警的原文案与顺序全部留在调用方，本模块只提供事实读取与能力探测。
// 读取语义基线 = 迁移前 safeContextGet（index.js:232、lib/settings.js:19）：
// ctx 缺失 / ctx.get 不存在 / ctx.get 抛错 → undefined，绝不抛出。能力探测只做形状判定，
// 不替调用方决定「可用/不可用」对应的分支与文案。

// 服务键常量表（15 项，顺序 = 派遣说明列举顺序）：新增服务只在此登记一次。
export const SERVICES = Object.freeze({
  agents: 'agents',
  tools: 'tools',
  llm: 'llm',
  userQuestions: 'userQuestions',
  sandboxPolicy: 'sandboxPolicy',
  ptcRuntime: 'ptcRuntime',
  sessionQuery: 'sessionQuery',
  subagents: 'subagents',
  configEditor: 'configEditor',
  profileContext: 'profileContext',
  dshHomePath: 'dshHomePath',
  appReady: 'appReady',
  loader: 'loader',
  settings: 'settings',
  editor: 'editor',
})

// 键清单与计数：供只读复核、ctx.inject 服务名引用与完整性断言使用，禁止在别处再列一遍。
export const SERVICE_KEYS = Object.freeze([
  SERVICES.agents,
  SERVICES.tools,
  SERVICES.llm,
  SERVICES.userQuestions,
  SERVICES.sandboxPolicy,
  SERVICES.ptcRuntime,
  SERVICES.sessionQuery,
  SERVICES.subagents,
  SERVICES.configEditor,
  SERVICES.profileContext,
  SERVICES.dshHomePath,
  SERVICES.appReady,
  SERVICES.loader,
  SERVICES.settings,
  SERVICES.editor,
])
export const SERVICE_COUNT = SERVICE_KEYS.length

// 读取惯用法 1／3：安全读取（等价迁移前 safeContextGet）：任何异常都折叠为 undefined。
export function serviceGet(ctx, key) {
  try {
    return ctx !== undefined && ctx !== null && typeof ctx.get === 'function' ? ctx.get(key) : undefined
  } catch (error) {
    return undefined
  }
}

// 读取惯用法 2／3：保留原始抛出（等价迁移前 `typeof ctx.get === 'function' ? ctx.get(key) : undefined`）。
// 用于迁移前本就未吞错的读取点；是否吞错由调用方按原分支决定，本模块不统一改写。
export function serviceGetUncaught(ctx, key) {
  return ctx !== undefined && ctx !== null && typeof ctx.get === 'function' ? ctx.get(key) : undefined
}

// 读取惯用法 3／3：child／agent 句柄（等价迁移前 `typeof child.get === 'function' ? child.get('x') : child.x`）。
// 同样不吞错；调用方沿用原有的 try/catch 包裹。
export function serviceGetOrProperty(scope, key) {
  if (scope === undefined || scope === null) return undefined
  if (typeof scope.get === 'function') return scope.get(key)
  return scope[key]
}

// 能力探测（通用）：present 只判「非 undefined 且非 null」，value 原样返回，
// 不把「存在但形状不符」这一分支替调用方合并掉。
export function probeService(ctx, key) {
  const value = serviceGet(ctx, key)
  return { present: value !== undefined && value !== null, value }
}

// 能力探测（布尔）：等价 probeService(ctx, key).present。
export function hasService(ctx, key) {
  const value = serviceGet(ctx, key)
  return value !== undefined && value !== null
}

// 能力探测（句柄）：configEditor 形状判定，逐字沿用迁移前 index.js:262-265 与 lib/settings.js:51-54：
// 需同时具备 configuration 与 edit 两个函数成员才可用，否则 null。
export function configEditorOf(ctx) {
  const editor = serviceGet(ctx, SERVICES.configEditor)
  return editor !== undefined && editor !== null && typeof editor.configuration === 'function' && typeof editor.edit === 'function' ? editor : null
}

// 能力探测（句柄）：dshHomePath 提供者形状，沿用迁移前 `typeof homeProvider === 'function'`；否则 null。
export function dshHomeProviderOf(ctx) {
  const provider = serviceGet(ctx, SERVICES.dshHomePath)
  return typeof provider === 'function' ? provider : null
}

// 能力探测（句柄）：appReady 形状，沿用迁移前 lib/settings.js:264-265、333-335：
// 需具备 onReady 函数成员才可用，否则 null（调用方原有的 undefined／null／缺 onReady 三分支合取后同值）。
export function appReadyOf(ctx) {
  const ready = serviceGet(ctx, SERVICES.appReady)
  return ready !== undefined && ready !== null && typeof ready.onReady === 'function' ? ready : null
}

// 能力探测（句柄）：tools 注册形状，沿用迁移前 index.js:608-609：需具备 register 函数成员才可用，否则 null。
export function toolsRegistryOf(ctx) {
  const tools = serviceGet(ctx, SERVICES.tools)
  return tools !== undefined && tools !== null && typeof tools.register === 'function' ? tools : null
}

// 能力探测（句柄）：userQuestions 形状，沿用迁移前 index.js:560-577：需具备 ask 函数成员才可用；
// 不可用时返回 undefined（与迁移前 `if (service === undefined)` 判定同值，分支条件不变）。
export function userQuestionsOf(ctx) {
  const service = serviceGet(ctx, SERVICES.userQuestions)
  return service !== undefined && service !== null && typeof service.ask === 'function' ? service : undefined
}
