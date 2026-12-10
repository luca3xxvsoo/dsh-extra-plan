// sessionEvents/isSubagentChild 的唯一来源：纯函数只读入参、不保存模块或会话状态；
// index.js 与 model-routing.js 共用同一实现，避免两侧漂移。
// 宿主 snapshotEvents() 无参按契约返回冻结事件数组，snapshotEvents(from,to)/eventAt(seq) 提供范围或单点读取。
// 仅 session 或 snapshotEvents 方法缺失时返回 []；不校验宿主方法的返回值。
// 子代理识别先看 session.header，再扫 descriptor 事件 DTO；主会话不缓存 false。
// events（可选第二参，T8）：调用方已用 observeSession 预取到不可变快照时直接传入复用（同一次钩子内
// 多处消费共用同一份数组，免掉重复物化）；不传/传 undefined 仍走 snapshotEvents 兜底。
// 改造8（账本与弃用迁移）后，@deprecated 同步兜底仍被两类调用方使用：tools/pre-execute（同步钩子
// 无法 await observeSession），以及未显式传 events 的调用方（isSubagentChild 多处判定、isBootstrapPhase
// 的既有夹具/同步调用方）——不再按「只剩两处」计数。
// usage 账本已改为插件启动时扫描本地会话日志维护，不再经本函数读事件。
// 显式 events 不是数组时按未传处理，回落到宿主快照。
//
// A 阶段 B3-3（DTO 通道）：新增 sessionEventDtos 作为归一化入口（内部经 lib/host/session-events.js），
// child 判定改为消费 DTO。硬约束：sessionEvents 的公开输出形状保持不变——仍返回原始宿主事件数组，
// lib/gate-decisions.js 的 23 个判定函数直接消费它；宿主事件形状知识只存在于适配器。
import { EVENT, SESSION_ORIGIN } from './host/contract.js'
import { scopedPortOf } from './host/port.js'
import { toSessionEventDtos } from './host/session-events.js'

export function sessionEvents(session, events) {
  if (events !== undefined && Array.isArray(events)) return events
  if (session === undefined || session === null) return []
  // 0.2.2 已 @deprecated（宿主 Session 类型仍保留该签名），作为同步读取的兼容回退。
  // tools/pre-execute 等同步路径无法 await observeSession；未提供有效快照的调用方也可回退到此处。
  // 宿主方法存在时直接返回它的结果，不把快照读取失败转换成空数组。
  // usage 账本不再经此函数（改为启动扫描会话日志）。
  if (typeof session.snapshotEvents === 'function') return session.snapshotEvents()
  return []
}

// DTO 通道（B3-3 新增）：与 sessionEvents 同一份原始事件的归一化视图，形状由 lib/host/contract.js 定义，
// 归一化只发生在 lib/host/session-events.js。长度、顺序与原始事件一一对应（不去重、不排序、不丢弃）。
// events 入参语义与 sessionEvents 完全一致（显式快照 / 快照回落 / 非数组按未传处理）；
// 原始通道在 B3 期间保持不变，闸门迁移（B5）完成前不移除。
export function sessionEventDtos(session, events) {
  return toSessionEventDtos(sessionEvents(session, events))
}

// Session 读取迁移（T8，0.2.2）：经 agent 作用域 port 能力探测取 sessionQuery 服务，为 async 钩子预取一份不可变
// SessionObservation（extends Disposable）。拿不到服务 / 方法缺失 / 调用抛错一律返回 undefined，
// 调用方据此落回上面 sessionEvents 的 @deprecated 同步兜底。宿主 SessionObservation 继承 Disposable、
// 只提供 [Symbol.dispose]() 而无独立释放方法，故返回的 lease 由调用方在 finally 里先判 lease 与
// [Symbol.dispose] 可用、再调用 lease[Symbol.dispose]() 释放。
export async function observeSessionLeaseOf(agent) {
  if (agent === undefined || agent === null) return undefined
  let service
  try {
    const port = scopedPortOf(agent)
    if (port === undefined || port === null) return undefined
    service = port.service('sessionQuery')
  } catch (error) {
    return undefined
  }
  if (service === undefined || service === null || typeof service.observeSession !== 'function') return undefined
  try {
    return await service.observeSession(agent.session.header.id)
  } catch (error) {
    return undefined
  }
}

// 可靠子代理识别（持久标记）：优先 session.header，日志 descriptor 扫描兜底。
// events（可选入参，P1-4）：调用方已持有同一份任务内快照时直接传入复用（同一次 tools/pre-execute
// 内多处判定共用一份快照）；不传/传 undefined 时内部自取 snapshotEvents()（其它调用点行为不变）。
// 语义不变：header 命中即 true；header 未标记时仍按事件流里的 descriptor DTO 兜底扫描，
// 主会话（无 origin/delegationDepth 且无 descriptor）每趟仍全量扫、不缓存 false。
// B3-3：三路判据 = 会话头 origin 常量、delegationDepth、descriptor DTO；不再直接比较宿主事件标识。
export function isSubagentChild(agent, events) {
  if (agent === undefined || agent === null) return false
  const session = agent.session
  if (session === undefined || session === null) return false
  const header = session.header
  if (header !== undefined && header !== null) {
    if (header.origin === SESSION_ORIGIN.SUBAGENT) return true
    if (typeof header.delegationDepth === 'number' && header.delegationDepth > 0) return true
  }
  const dtos = sessionEventDtos(session, events)
  for (const dto of dtos) {
    if (dto !== null && typeof dto === 'object' && dto.kind === EVENT.DESCRIPTOR) return true
  }
  return false
}
