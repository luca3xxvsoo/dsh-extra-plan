// 插件挂载与宿主 fiber 形状的唯一真源（lib/host 之外不得直接触达 fiber）。
// mountPlugin 交出的 handle 一律冻结且只有 dispose 一个方法；fiber 本身不进任何签名或返回值。
// carrier 的共享表与引用计数只在本模块级、以宿主 loader 服务实例为 key，绝不进参数、进返回值或写宿主对象。
// 共享判定只看对象身份：plugin 与宿主 loader.builtins.group 是同一个构造函数时才走 carrier 共享路径
// （即 client carrier 场景），其余挂载逐次独立、各自释放。
// disposePlugins 逆序释放；某项失败先 onError(handle, error) 再继续释放其余；全部结束后重抛首个错误。
// bindPresentationPolicy 经 scope-registry 由 port 反查真作用域，再用其 fiber 调 settings 服务的 configure。
// 导出：mountPlugin、disposePlugins、bindPresentationPolicy。

import { SERVICES, serviceGetOrProperty } from './services.js'
import { rawScopeOf } from './scope-registry.js'

const carrierByLoader = new WeakMap()

function loaderOf(rawScope) {
  try {
    const loader = serviceGetOrProperty(rawScope, SERVICES.loader)
    return loader === undefined || loader === null ? undefined : loader
  } catch (error) {
    return undefined
  }
}

function groupOf(loader) {
  if (loader === undefined) return undefined
  const builtins = loader.builtins
  return builtins === undefined || builtins === null ? undefined : builtins.group
}

function registeredOf(rawScope, plugin, config) {
  if (typeof rawScope.plugin !== 'function') throw new TypeError('lib/host/plugin-mount: 作用域不支持插件挂载')
  return config === undefined ? rawScope.plugin(plugin) : rawScope.plugin(plugin, config)
}

async function disposeRegistered(registered) {
  if (registered === undefined || registered === null) return undefined
  if (typeof registered.dispose !== 'function') throw new TypeError('lib/host/plugin-mount: 宿主未返回可释放句柄')
  return registered.dispose()
}

function handleOf(dispose) {
  return Object.freeze({ dispose })
}

function carrierOf(loader, rawScope, plugin, config) {
  const existing = carrierByLoader.get(loader)
  if (existing !== undefined) return existing
  const created = { registered: registeredOf(rawScope, plugin, config), refs: 0 }
  carrierByLoader.set(loader, created)
  return created
}

function independentHandleOf(registered) {
  let released = false
  return handleOf(() => {
    if (released) return undefined
    released = true
    return disposeRegistered(registered)
  })
}

function sharedCarrierHandleOf(loader, shared) {
  shared.refs += 1
  let released = false
  return handleOf(() => {
    if (released) return undefined
    released = true
    shared.refs -= 1
    if (shared.refs > 0) return undefined
    carrierByLoader.delete(loader)
    const registered = shared.registered
    shared.registered = undefined
    return disposeRegistered(registered)
  })
}

export function mountPlugin(port, plugin, config) {
  if (plugin === undefined || plugin === null) throw new TypeError('lib/host/plugin-mount: mountPlugin 需要插件')
  const rawScope = rawScopeOf(port)
  if (rawScope === null) throw new TypeError('lib/host/plugin-mount: mountPlugin 需要已登记的 port')
  const loader = loaderOf(rawScope)
  const shared = loader !== undefined && plugin === groupOf(loader) ? carrierOf(loader, rawScope, plugin, config) : undefined
  if (shared === undefined) {
    const registered = registeredOf(rawScope, plugin, config)
    return independentHandleOf(registered)
  }
  return sharedCarrierHandleOf(loader, shared)
}

export async function disposePlugins(handles, onError) {
  const list = Array.isArray(handles) ? handles : []
  let firstError
  for (let index = list.length - 1; index >= 0; index -= 1) {
    const handle = list[index]
    try {
      await disposeRegistered(handle)
    } catch (error) {
      if (firstError === undefined) firstError = error
      if (typeof onError === 'function') {
        try {
          onError(handle, error)
        } catch (reportError) {
          // 报告失败不打断释放：重抛对象仍是首个释放错误。
        }
      }
    }
  }
  if (firstError !== undefined) throw firstError
  return undefined
}

export function bindPresentationPolicy(settingsService, port, presentation) {
  if (settingsService === undefined || settingsService === null || typeof settingsService.configure !== 'function') {
    throw new TypeError('lib/host/plugin-mount: bindPresentationPolicy 需要可用的 settings 服务')
  }
  const rawScope = rawScopeOf(port)
  if (rawScope === null) throw new TypeError('lib/host/plugin-mount: bindPresentationPolicy 需要已登记的 port')
  const fiber = rawScope.fiber
  if (fiber === undefined || fiber === null) throw new TypeError('lib/host/plugin-mount: bindPresentationPolicy 的作用域缺少 fiber')
  return settingsService.configure(presentation, fiber)
}
