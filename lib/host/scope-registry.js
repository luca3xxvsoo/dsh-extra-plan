// 作用域对象与真 root 的唯一登记处（lib/host 内部使用；host 外不得 import 本模块）。
// 两份登记状态都只放模块级 WeakMap：port → 真作用域；真 root → 不透明 token；token → 真 root。
// 不把状态挂到任何宿主对象上：不写作用域或 root 的属性、不写全局对象、不用符号键；
// token 是唯一的 root 出口，且只是冻结的小壳对象——真 root 绝不作返回值交给 host 外调用点。
// 导出：registerScope、rawScopeOf、rootTokenOf、rootOfToken。

const scopeByPort = new WeakMap()
const tokenByRoot = new WeakMap()
const rootByToken = new WeakMap()

function usableKey(value) {
  return value !== null && (typeof value === 'object' || typeof value === 'function')
}

// 真 root 的判定与 lib/settings.js 迁移前 diagnosticPruneRootOf 同口径：作用域自带 root 就用它，否则作用域自身。
function rootOfScope(rawScope) {
  if (!usableKey(rawScope)) return null
  try {
    const root = rawScope.root
    return usableKey(root) ? root : rawScope
  } catch (error) {
    return rawScope
  }
}

export function registerScope(port, rawScope) {
  if (!usableKey(port)) throw new TypeError('lib/host/scope-registry: registerScope 需要对象型 port')
  if (rawScope === undefined || rawScope === null) throw new TypeError('lib/host/scope-registry: registerScope 需要非空作用域')
  scopeByPort.set(port, rawScope)
  return port
}

export function rawScopeOf(port) {
  if (!usableKey(port)) return null
  const rawScope = scopeByPort.get(port)
  return rawScope === undefined ? null : rawScope
}

export function rootTokenOf(port) {
  const rawScope = rawScopeOf(port)
  if (rawScope === null) return null
  const root = rootOfScope(rawScope)
  if (root === null) return null
  const registered = tokenByRoot.get(root)
  if (registered !== undefined) return registered
  const token = Object.freeze({ kind: 'dsh-extra-plan/root-token' })
  tokenByRoot.set(root, token)
  rootByToken.set(token, root)
  return token
}

export function rootOfToken(token) {
  if (!usableKey(token)) return null
  const root = rootByToken.get(token)
  return root === undefined ? null : root
}
