// 后台归档 Worker 的内部传输协议；不持有宿主、端口或授权上下文。
export const PROTOCOL_VERSION = 1

// 双端共享的业务终态，不包含传输故障。
export function isNonFailureStatus(value) {
  return value === 'archived' || value === 'up-to-date' || value === 'cancelled' || value === 'skipped'
}

export function isTerminalStatus(value) {
  return value === 'failed' || isNonFailureStatus(value)
}

// 把异常收敛为可传输的诊断字段，不发送异常对象本身。
export function errorDetails(error, fallbackCode = 'worker-failed') {
  const code = error !== null && typeof error === 'object' && typeof error.code === 'string' ? error.code : fallbackCode
  const message = error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== ''
    ? error.message
    : typeof error === 'string' && error !== '' ? error : fallbackCode
  return { code, message }
}

// 只快照现有描述。缺省用途在 pathContext 中归一为 null，重建时须恢复为字段缺省。
export function capabilitySnapshot(value) {
  if (value === null || typeof value !== 'object') return {}
  const result = {}
  for (const [key, descriptor] of Object.entries(value)) {
    if (descriptor === null || typeof descriptor !== 'object' || descriptor.name !== key) continue
    const { path, type, access, purpose } = descriptor
    if (typeof path !== 'string' || typeof type !== 'string' || typeof access !== 'string') continue
    const projected = { name: key, path, type, access }
    if (purpose !== null && purpose !== undefined) {
      if (typeof purpose !== 'string') throw Object.assign(new TypeError('用途必须是非空字符串'), { code: 'PURPOSE_REQUIRED' })
      projected.purpose = purpose
    }
    result[key] = projected
  }
  return result
}
