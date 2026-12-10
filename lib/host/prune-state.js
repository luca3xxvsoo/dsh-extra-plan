// 诊断日志清理状态的唯一登记处：状态放模块级 WeakMap，key 是经 scope-registry 由 token 取到的真 root，
// 随 root 生命周期自动回收；不在 root 或作用域上写任何属性，也不用符号键，真 root 永不外泄。
// host 外只持不透明 token，经 pruneStateOf(token) 取同一份状态实例。
// 导出：pruneStateOf。

import { rootOfToken } from './scope-registry.js'

const pruneStateByRoot = new WeakMap()

export function pruneStateOf(rootToken) {
  const root = rootOfToken(rootToken)
  if (root === null) return null
  const existing = pruneStateByRoot.get(root)
  if (existing !== undefined) return existing
  const created = new Map()
  pruneStateByRoot.set(root, created)
  return created
}
