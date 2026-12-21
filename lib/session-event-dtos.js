// 共享会话事件入参归一化：闸门与状态通知都只消费 contract 事件 DTO；不持有宿主事件标识、不接触宿主对象、不写盘。
// 宿主事件形状知识唯一来源 = lib/host/session-events.js；本模块只做两形态入参归一、序列判别与按引用缓存。
import { EVENT_KINDS } from './host/contract.js'
import { toSessionEventDtos } from './host/session-events.js'

// ── 事件入参归一化：消费者只消费 contract 事件 DTO ─────────────────────────────
// 入参两种形态都接受：
//   ① 原始宿主事件数组 → 经适配器归一化一次，结果按「原始数组引用」进 WeakMap 缓存，
//      同一次钩子内多处判定共用同一份 DTO 序列（以数组引用为键，不跨数组误用）；
//   ② 已归一化 DTO 序列 → 按契约基础键识别后原样返回，绝不二次归一化
//      （二次归一化的后果是每行都压成 unknown、类型语义全失）。
// 非数组入参（含 null / undefined）一律给空序列，且不写缓存。
const SESSION_EVENT_KINDS = new Set(EVENT_KINDS)
const sessionEventDtoCache = new WeakMap()

// DTO 序列判别：数组非空、逐元素为普通对象，且同时具备契约基础键——kind 是已知事件类型
// （EVENT_KINDS 之一）、index 是非负整数（适配器写入的原始行下标）。原始宿主行用 type/data 承载事件形状、
// 不具备该键组合，故不会被误判成 DTO 序列。
function isSessionEventDtoSequence(events) {
  if (events.length === 0) return false
  for (const item of events) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) return false
    if (typeof item.kind !== 'string' || !SESSION_EVENT_KINDS.has(item.kind)) return false
    if (!Number.isInteger(item.index) || item.index < 0) return false
  }
  return true
}

// 原始事件数组 → DTO 序列（同一数组引用只归一化一次）；DTO 序列原样返回；非数组给空序列。
export function eventDtosOf(events) {
  if (!Array.isArray(events)) return []
  if (isSessionEventDtoSequence(events)) return events
  const cached = sessionEventDtoCache.get(events)
  if (cached !== undefined) return cached
  const dtos = toSessionEventDtos(events)
  sessionEventDtoCache.set(events, dtos)
  return dtos
}
