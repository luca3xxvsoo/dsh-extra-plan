// dsh-extra-plan 自建工具子集 registry（鸭子类型，宿主 tools.include 收编的那一方）。
// 0.3.0 删除了 register(tool, { when }) 相位门，改为「插件根 include 一次 + 按 agent set(agent, names)」：
// 本模块就是被 include 的源，形状对齐宿主 AgentToolRegistry（register／get／getAll／set／has）；
// 宿主在查询期按 scope 调 getAll(scope)／get(name, scope) 取数，注册收编期调无参 getAll()。
// 宿主侧口径（dsh-tools collectToolCandidates／findToolCandidate／ToolEntries.include／ToolLayer.names）：
//   collectToolCandidates 逐源 source.getAll(scope)；findToolCandidate 逐源 source.get(name, scope)；
//   include 与 names 逐源无参 source.getAll() 取名字，做冲突检查与可收窄名枚举。
// 硬约束（违反即返工，见方案批次 2 全局约束 2／3）：
//   1) getAll() 无参必须返回全量定义。无参返回空数组会让宿主 include 的冲突检查静默放行，
//      冲突被推迟到查询期由 resolveToolCandidate 整表抛 ambiguousTool；
//   2) 本模块绝不回调宿主 tools 服务，也不 import 任何宿主官方 SDK 包、不持有作用域对象：
//      宿主在一次 include 事务内把 include 与取数串在一起（ToolEntries.resolve → inclusion cycle），
//      回代宿主取数必抛 ToolCompositionError；
//   3) 本模块只做「名字集合 → 定义」的存储与校验：不判定该不该 set、不排序、不写盘、不 spawn、
//      不读服务、不吞调用方错误（set 的未注册名校验错原样抛给调用方）。
// 语义（与宿主 AgentToolRegistry 对齐）：
//   getAll()          → 全量定义数组（注册顺序）；scope 为 undefined／null（无参）即此路
//   getAll(scope)     → 该 scope 被 set 过的名字对应定义；从未 set 过的 scope 返回 []（不是全量）
//   get(name)         → 定义或 undefined（无 scope 的注册视图）
//   get(name, scope)  → 仅当该 scope 被 set 过且含此名时返回定义，否则 undefined
//   set(scope, names) → 用 names 整体替换该 scope 的名字集；含未注册名字时整次抛错（错误信息含该名字）
//   has(scope)        → 该 scope 是否被 set 过
//   register(def)     → 返回幂等 disposer；调用后该名字从全量与所有 scope 的取数结果中消失
//   dispose()         → 清空全部注册与 scope 集合；此后取数为空，register／set 抛错
// 条目校验只要求「对象且 name 为非空字符串」：完整定义校验仍在宿主查询期，本模块不重复、不弱化宿主校验。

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
    definitions.clear()
  }

  return { register, get, getAll, set, has, dispose }
}
