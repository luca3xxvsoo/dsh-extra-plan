// 宿主作用域入口：port 是项目自有、冻结的对象，host 外只持有它，不持有宿主作用域对象。
// 方法集固定十项：get(name)、service(name)、serviceUncaught(name)、serviceOrProperty(name)、
// on(event, listener, options)、effect(callback, label)、onDispose(disposer, label)、withScoped(services, run)、
// promptVariable()、rootToken()。
// effect 与 onDispose 是两种不同的宿主注册语义，不可互换：
//   effect(callback, label) 注册时立即执行 callback，callback 的返回值作为 disposer（等价宿主 effect(callback, label)）；
//   onDispose(disposer, label) 注册现成 disposer，注册时不调用它（等价宿主 effect(() => disposer, label)）。
// get 是公开 API；service 只是 get 的包装；三个服务读取族一律复用 lib/host/services.js 的既有实现
// （serviceGet／serviceGetUncaught／serviceGetOrProperty），本模块不重写任何读取判定。
// port 上不放宿主作用域对象、真 root 或其它宿主句柄字段：root 能力只经 rootToken() 交出。
// withScoped(services, run)：宿主有 inject 时原样透传 services 调 inject，等 deps 就绪后以注入子作用域包出的
// port 执行 run（run 收到的是 port，不是宿主子作用域；此时不立即执行 run）；宿主无 inject 时降级为在根作用域
// 的受限 port 上立即执行 run，保持对最小作用域的容忍。
// 导出：createHostPort、createScopedPort、scopedPortOf、onCommittedStepEnd。

import { serviceGet, serviceGetUncaught, serviceGetOrProperty } from './services.js'
import { registerScope, rootTokenOf } from './scope-registry.js'

// 提示词变量登记用到的宿主服务键：services.js 的 15 键表尚未收录，只在本模块按服务名读取一次。
const PROMPT_VARIABLE_SERVICE = 'systemPrompt'

function memberOf(rawScope, member) {
  if (rawScope === undefined || rawScope === null) return undefined
  try {
    const value = rawScope[member]
    return typeof value === 'function' ? value.bind(rawScope) : undefined
  } catch (error) {
    return undefined
  }
}

function createPort(rawScope, allowed) {
  const allow = allowed === undefined || allowed === null ? null : allowed
  const permitted = (name) => allow === null || allow.has(name)
  const port = {
    get(name) {
      if (!permitted(name)) return undefined
      return serviceGet(rawScope, name)
    },
    service(name) {
      return port.get(name)
    },
    serviceUncaught(name) {
      if (!permitted(name)) return undefined
      return serviceGetUncaught(rawScope, name)
    },
    serviceOrProperty(name) {
      if (!permitted(name)) return undefined
      return serviceGetOrProperty(rawScope, name)
    },
    on(event, listener, options) {
      const subscribe = memberOf(rawScope, 'on')
      if (subscribe === undefined) return undefined
      return options === undefined ? subscribe(event, listener) : subscribe(event, listener, options)
    },
    effect(callback, label) {
      if (typeof callback !== 'function') throw new TypeError('lib/host/port: effect 需要回调函数')
      const registered = memberOf(rawScope, 'effect')
      if (registered === undefined) return undefined
      return registered(callback, label)
    },
    onDispose(execute, label) {
      if (typeof execute !== 'function') throw new TypeError('lib/host/port: onDispose 需要函数')
      const effect = memberOf(rawScope, 'effect')
      if (effect === undefined) return undefined
      return effect(() => execute, label)
    },
    withScoped(services, run) {
      if (typeof run !== 'function') throw new TypeError('lib/host/port: withScoped 需要回调函数')
      const subset = new Set(Array.isArray(services) ? services : [])
      const inject = memberOf(rawScope, 'inject')
      if (inject === undefined) return run(createScopedPort(rawScope, subset))
      return inject(services, (child) => run(createScopedPort(child, subset)))
    },
    promptVariable() {
      const registry = serviceGet(rawScope, PROMPT_VARIABLE_SERVICE)
      if (registry === undefined || registry === null || typeof registry.variable !== 'function') return undefined
      return Object.freeze({ variable: (name, provider) => registry.variable(name, provider) })
    },
    rootToken() {
      return rootTokenOf(port)
    },
  }
  registerScope(port, rawScope)
  return Object.freeze(port)
}

// 宿主作用域（插件上下文）→ port。
export function createHostPort(ctx) { return createPort(ctx, null) }

// 提交后步收尾：只在宿主已提交并广播 step/end 时，把对应 Session 交给同步业务回调。
// 订阅沿用 port.on，不扩展 port 对象方法；只读事件类型，不读 data，不做异步续接。
export function onCommittedStepEnd(port, listener) {
  if (typeof listener !== 'function') throw new TypeError('lib/host/port: onCommittedStepEnd 需要回调函数')
  return port.on('session/event', (session, event) => {
    if (event === null || typeof event !== 'object' || event.type !== 'step/end') return
    listener(session)
  })
}

// 子作用域（例如 agent 作用域）→ port；allowed 只供 withScoped 内部收窄服务集。
export function createScopedPort(scope, allowed) {
  return createPort(scope, allowed)
}

// agent 句柄 → port：agent 的作用域只在此处读取一次，随后一律交 createScopedPort。
export function scopedPortOf(agent) {
  const scope = agent === undefined || agent === null ? undefined : agent.ctx
  return createScopedPort(scope, null)
}
