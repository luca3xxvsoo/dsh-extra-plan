// 派遣通知总线：主会话与子代理经各自 preset 的 apply 共用同一张「主会话 → 子会话」待通知表。
// 共享口径：模块级 WeakMap 以宿主服务实例（优先 agents，取不到退回 loader）为键，同一键重复调用返回同一 Map；
// 取不到可用键时每次返回新 Map（退化为不共享）。只经 rawScopeOf(port) 读取真作用域，
// 不写宿主对象属性、不写全局对象、不用符号键；host 外只拿到待通知 Map，不持有宿主对象本身。
// 导出：dispatchNoticeBusOf。
import { SERVICES, serviceGetOrProperty } from './services.js'
import { rawScopeOf } from './scope-registry.js'

const busByHostKey = new WeakMap()

function usableKey(value) {
  return value !== null && (typeof value === 'object' || typeof value === 'function')
}

function stableKeyOf(value) {
  if (!usableKey(value)) return value
  let original
  try {
    original = value[Symbol.for('cordis.original')]
  } catch (error) {
    return value
  }
  return usableKey(original) ? original : value
}

function hostKeyOf(port) {
  const rawScope = rawScopeOf(port)
  if (!usableKey(rawScope)) return null
  for (const serviceName of [SERVICES.agents, SERVICES.loader]) {
    let service
    try {
      service = serviceGetOrProperty(rawScope, serviceName)
    } catch (error) {
      continue
    }
    if (usableKey(service)) return stableKeyOf(service)
  }
  return null
}

export function dispatchNoticeBusOf(port) {
  const key = hostKeyOf(port)
  if (key === null) return new Map()
  const existing = busByHostKey.get(key)
  if (existing !== undefined) return existing
  const bus = new Map()
  busByHostKey.set(key, bus)
  return bus
}
