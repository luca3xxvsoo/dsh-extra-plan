// 当前会话额外工作区根的只读适配器：从 sessionQuery 的观察租约读取 environment 状态标识，
// 再从 workspaceRegistry.environments 读取该环境的目录资源，过滤成纯字符串 DTO。
// 口径与宿主 session-environment 的 usableDirectories 一致：物理拼写一致且存在的目录、
// 排除 cwd 及其子目录、互不包含；只读取事实，不注册授权、不写盘、不缓存、不跨会话复用。
// 任何服务缺失、观察失败、状态错误或无环境一律降级为空数组，租约始终在 finally 释放。

import * as fs from 'node:fs'
import * as path from 'node:path'
import { SERVICES, serviceGet } from './services.js'

// 与宿主本地文件系统注册目录时使用的 node:fs/promises realpath 同源，保证物理拼写可直接比较。
const realpathSync = fs.realpathSync
const ENVIRONMENT_PROJECTION_KEY = 'environment'

// 租约只提供 [Symbol.dispose]，老形状的 dispose 方法作为兼容兜底；释放失败不改变读取结论。
function releaseLease(lease) {
  if (lease === undefined || lease === null) return
  try {
    if (typeof lease[Symbol.dispose] === 'function') lease[Symbol.dispose]()
    else if (typeof lease.dispose === 'function') lease.dispose()
  } catch (error) {
    // 释放异常不向调用方抛出。
  }
}

// 物理目录：必须是当前执行世界的绝对路径、确实存在且为目录，返回值是解析后的物理拼写。
function physicalDirectoryOf(value) {
  if (typeof value !== 'string' || value === '' || !path.isAbsolute(value)) return null
  let physical
  try {
    physical = realpathSync(value)
  } catch (error) {
    return null
  }
  try {
    return fs.statSync(physical).isDirectory() ? physical : null
  } catch (error) {
    return null
  }
}

// 目录包含判定（词法、按平台分隔符）；与宿主 usableDirectories 的 within 同口径。
function within(root, candidate) {
  const rest = path.relative(root, candidate)
  return rest === '' || (rest !== '..' && !rest.startsWith('..' + path.sep) && !path.isAbsolute(rest))
}

// 只取资源上的字符串路径，随后逐项过滤；物理拼写必须与登记的根完全一致。
function usableRoots(resources, cwd) {
  const raw = []
  for (const resource of resources) {
    if (resource === undefined || resource === null || typeof resource.path !== 'string') continue
    if (resource.path === cwd || !path.isAbsolute(resource.path)) continue
    raw.push(resource.path)
  }
  const candidates = [...new Set(raw)]
  const physicalCwd = physicalDirectoryOf(cwd)
  const main = physicalCwd ?? (typeof cwd === 'string' && cwd !== '' && path.isAbsolute(cwd) ? path.normalize(cwd) : undefined)
  const present = []
  for (const root of candidates) {
    if (physicalDirectoryOf(root) !== root) continue
    if (main !== undefined && within(main, root)) continue
    present.push(root)
  }
  const usable = present.filter((root) => !present.some((other) => other !== root && within(other, root)))
  return Object.freeze(usable)
}

// 返回当前会话所跟随环境的额外可用目录（纯字符串数组）；不保留观察租约、环境或任何宿主对象。
export async function additionalWorkspaceRootsOf(host, sessionId, options = {}) {
  let lease
  try {
    if (typeof sessionId !== 'string' || sessionId === '') return []
    const sessionQuery = serviceGet(host, SERVICES.sessionQuery)
    if (sessionQuery === undefined || sessionQuery === null || typeof sessionQuery.observeSession !== 'function') return []
    const registry = serviceGet(host, SERVICES.workspaceRegistry)
    if (registry === undefined || registry === null) return []
    const environments = registry.environments
    if (environments === undefined || environments === null || typeof environments.get !== 'function') return []
    const incoming = options === undefined || options === null ? {} : options
    const { cwd, signal } = incoming
    lease = await sessionQuery.observeSession(sessionId, { projectionMode: 'all', signal })
    if (lease === undefined || lease === null) return []
    const data = lease.data
    if (data === undefined || data === null || typeof data.getState !== 'function') return []
    const entry = data.getState(ENVIRONMENT_PROJECTION_KEY)
    if (entry === undefined || entry === null) return []
    // 先判 meta.error：投影折叠失败时不得把前缀状态当成当前环境。
    if (entry.meta === undefined || entry.meta === null || entry.meta.error) return []
    const id = entry.value === undefined || entry.value === null ? undefined : entry.value.id
    if (typeof id !== 'string' || id === '') return []
    const environment = environments.get(id)
    if (environment === undefined || environment === null || !Array.isArray(environment.resources)) return []
    return usableRoots(environment.resources, cwd)
  } catch (error) {
    return []
  } finally {
    releaseLease(lease)
  }
}
