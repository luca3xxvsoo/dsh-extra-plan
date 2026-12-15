import { parentPort, threadId, workerData } from 'node:worker_threads'
import { createPathContext } from './path-policy.js'
import { startupArchive } from './usage-ledger.js'
import { PROTOCOL_VERSION, capabilitySnapshot, errorDetails, isNonFailureStatus } from './usage-ledger-protocol.js'

const port = parentPort
const id = workerData !== null && typeof workerData === 'object' ? workerData.id : ''
let finished = false
let runStarted = false
let cancelView
let pathContext

function resultOf(value) {
  const source = value !== null && typeof value === 'object' ? value : {}
  const status = typeof source.status === 'string' ? source.status : 'failed'
  if (isNonFailureStatus(status)) {
    const result = { status }
    for (const key of ['reason', 'archivePath', 'rows', 'groups', 'scannedRows', 'scannedFiles', 'scannedSessions', 'scannedUsageSessions', 'monotonicWarnings', 'archiveBytes']) {
      if (source[key] !== undefined && (typeof source[key] === 'string' || typeof source[key] === 'number' || typeof source[key] === 'boolean')) result[key] = source[key]
    }
    return result
  }
  const details = source.error !== undefined ? errorDetails(source.error, typeof source.reason === 'string' ? source.reason : 'worker-failed') : { code: typeof source.reason === 'string' ? source.reason : 'worker-failed', message: typeof source.reason === 'string' ? source.reason : 'Worker 归档失败' }
  return { status: 'failed', reason: typeof source.reason === 'string' && source.reason !== '' ? source.reason : details.code, error: details }
}

function post(type, payload = {}) {
  if (port === null) return
  port.postMessage({ type, version: PROTOCOL_VERSION, id, ...payload })
}

function close() {
  if (port !== null) port.close()
}

function finish(value) {
  if (finished) return
  finished = true
  try {
    post('result', { result: resultOf(value) })
  } finally {
    close()
  }
}

function cancellationRequested() {
  return cancelView !== undefined && Atomics.load(cancelView, 0) !== 0
}

function validateAndRebuild() {
  if (port === null) throw new Error('Worker parentPort 不可用')
  if (workerData === null || typeof workerData !== 'object' || workerData.version !== PROTOCOL_VERSION || typeof workerData.id !== 'string' || workerData.id === '') throw new Error('WorkerData version/id 无效')
  if (!(workerData.cancelBuffer instanceof SharedArrayBuffer)) throw new Error('WorkerData cancelBuffer 无效')
  const raw = workerData.pathContext
  if (raw === null || typeof raw !== 'object') throw new Error('WorkerData pathContext 无效')
  cancelView = new Int32Array(workerData.cancelBuffer)
  pathContext = createPathContext({
    workspaceRoot: typeof raw.workspaceRoot === 'string' ? raw.workspaceRoot : null,
    hostDataRoot: typeof raw.hostDataRoot === 'string' ? raw.hostDataRoot : null,
    hostCapabilities: capabilitySnapshot(raw.hostCapabilities),
  })
}

try {
  validateAndRebuild()
  post('ready', { threadId })
} catch (error) {
  finish({ status: 'failed', reason: 'worker-init-failed', error: errorDetails(error, 'worker-init-failed') })
}

if (port !== null && !finished) {
  port.on('message', (message) => {
    if (finished) return
    if (message === null || typeof message !== 'object' || message.version !== PROTOCOL_VERSION || message.id !== id || (message.type !== 'run' && message.type !== 'cancel')) {
      finish({ status: 'failed', reason: 'worker-protocol', error: { code: 'worker-protocol', message: 'Worker 控制消息无效' } })
      return
    }
    if (message.type === 'cancel') {
      Atomics.store(cancelView, 0, 1)
      if (!runStarted) finish({ status: 'cancelled', reason: 'cancel-requested' })
      return
    }
    if (runStarted) return
    runStarted = true
    if (cancellationRequested()) {
      finish({ status: 'cancelled', reason: 'cancel-requested' })
      return
    }
    post('running', { threadId })
    finish(startupArchive(pathContext, { shouldCancel: cancellationRequested }))
  })
}
