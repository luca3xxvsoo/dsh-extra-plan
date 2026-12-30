// 插件根 tools.include 收编的工具子集；本模块对齐宿主 AgentToolRegistry 的形状。
// 收编与名字枚举：宿主调用无参 getAll() 获取按注册顺序排列的全量定义，供冲突检查与可收窄名枚举。
// 未传 scope（undefined／null）时，get(name) 从同一注册视图取单条。
// 按 scope 查询：getAll(scope) 按注册顺序返回该 scope 的名字集对应的定义，未登记的 scope 返回 []；
// get(name, scope) 仅在名字集包含该名且定义仍存在时返回定义，否则返回 undefined。
// set 先校验全部名字再替换该 scope 的集合，未知名整次抛错；has 只检查该 scope 是否有登记。
// 释放：register 返回幂等释放函数，仅删除仍指向该定义的注册；各 scope 查询随定义表变化。
// 整体 dispose 后 get/getAll 为空、has 为 false、register/set 抛错；不逐 scope 删除 WeakMap 关联。
// 本模块只做存储与校验，不决定何时 set，不读宿主服务或导入 SDK，也不强持有 scope。
// 宿主在收编事务内同步取数，不能回调宿主取数形成循环。定义只校验对象与非空 name，完整校验仍由宿主执行。

export function createToolSubset() {
  const definitions = new Map()
  const scopeNames = new WeakMap()
  let disposed = false

  const live = () => {
    if (disposed) throw new Error('tool subset is disposed')
  }

  // 注册：非法定义与同名重复注册在此抛错（由调用方按注册期错误分类）；返回幂等 disposer。
  const register = (definition) => {
    live()
    const name = definition !== null && typeof definition === 'object' ? definition.name : undefined
    if (typeof name !== 'string' || name === '') throw new Error('tool subset registration needs a definition object with a non-empty name')
    if (definitions.has(name)) throw new Error('tool subset already registers tool "' + name + '"')
    definitions.set(name, definition)
    let registered = true
    return () => {
      if (!registered) return
      registered = false
      if (definitions.get(name) === definition) definitions.delete(name)
      // 「从所有 scope 集合中消失」在读取期生效（getAll／get 按 definitions 过滤）：
      // WeakMap 不可枚举，不逐 scope 清理名字集。
    }
  }

  // 全量取数（无参）／按 scope 取数（未 set 过 → []）：宿主两种调用都在用，语义不可互换。
  const getAll = (scope) => {
    const all = [...definitions.values()]
    if (scope === undefined || scope === null) return all
    const names = scopeNames.get(scope)
    if (names === undefined) return []
    return all.filter((definition) => names.has(definition.name))
  }

  // 单名取数：无 scope 给注册视图；带 scope 只给该 scope 被 set 过的名。
  const get = (name, scope) => {
    if (typeof name !== 'string' || !definitions.has(name)) return undefined
    if (scope !== undefined && scope !== null) {
      const names = scopeNames.get(scope)
      if (names === undefined || !names.has(name)) return undefined
    }
    return definitions.get(name)
  }

  // 集合登记：名字必须已注册，否则整次抛错（错误信息列出全部未知名，供调用方分类与日志）。
  const set = (scope, names) => {
    live()
    if (scope === null || typeof scope !== 'object') throw new Error('tool subset set() needs an object scope (the Agent)')
    if (names === undefined || names === null || typeof names[Symbol.iterator] !== 'function') throw new Error('tool subset set() needs an iterable of tool names')
    const list = [...names]
    const unknown = list.filter((name) => !definitions.has(name))
    if (unknown.length > 0) {
      const quoted = unknown.map((name) => '"' + name + '"').join(', ')
      throw new Error('tool subset cannot add unregistered tool' + (unknown.length > 1 ? 's' : '') + ' ' + quoted)
    }
    scopeNames.set(scope, new Set(list))
  }

  const has = (scope) => {
    if (disposed) return false
    if (scope === null || typeof scope !== 'object') return false
    return scopeNames.has(scope)
  }

  const dispose = () => {
    disposed = true
    // get/getAll 看不到已清空的定义，has 通过 disposed 返回 false。
    definitions.clear()
  }

  return { register, get, getAll, set, has, dispose }
}
