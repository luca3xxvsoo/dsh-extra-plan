import { createReadStream, createWriteStream, existsSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { join } from 'node:path'
import { resolveHostPath, prepareWriteTarget, validateReadTarget } from './path-policy.js'

// 诊断日志保留期裁剪：只处理 <host 根>/logs/dsh-extra-plan 下的 .jsonl 诊断日志。
// 全部诊断 JSONL（usage ledger 除外）统一按固定 UTC+8 北京时间昨日零点裁剪，保留今天/昨天两个自然日。
// 不处理 usage-ledger：该文件由 lib/usage-ledger.js 的 startupArchive 归档链路自行管理。
// 清理算法为前缀边界裁剪：分界线=首个可解析且 cutoff<=ts<=now 的行；不可解析行（空行/坏JSON/无ts/非法ts）与未来时间行（ts>now，时钟过快写入）不作为分界，作为前缀候选随前缀删除。
// 从分界行的字节起点原样保留尾部，源版本变更则放弃替换。
// 文件0行或分界在首行时零写，全部为前缀候选时清空为空文件。
export const LOG_DIRECTORY = 'logs/dsh-extra-plan'
export const EXCLUDED_LOG_FILES = Object.freeze(['extra-plan-usage-ledger.jsonl'])
const DAY_MS = 86400000
const OFFSET_MS = 28800000
const PURPOSE = 'diagnostics'

function beijingYesterdayCutoffMs(now) {
  return (Math.floor((now + OFFSET_MS) / DAY_MS) - 1) * DAY_MS - OFFSET_MS
}

function parsedTsOf(line) {
  const text = typeof line === 'string' ? line.trim() : ''
  if (text === '') return null
  let row
  try { row = JSON.parse(text) } catch { return null }
  if (row === null || typeof row !== 'object') return null
  const ts = row.ts
  if (typeof ts !== 'string') return null
  const value = Date.parse(ts)
  return Number.isNaN(value) ? null : value
}

// Windows 上 rename 覆盖要求目标文件不再被任何句柄持有，故读流必须显式关闭并等待 close。
function closeInput(input) {
  return new Promise((resolve) => {
    if (input.closed === true) {
      resolve()
      return
    }
    input.once('close', () => resolve())
    input.destroy()
  })
}

function diagnosticReadTarget(pathContext, filePath, expectedType) {
  const target = resolveHostPath(pathContext, filePath, { purpose: PURPOSE })
  return validateReadTarget(pathContext, target, { expectedType, purpose: PURPOSE })
}

function sourceVersion(pathContext, filePath) {
  try {
    const { realPath } = diagnosticReadTarget(pathContext, filePath, 'file')
    const stat = statSync(realPath, { bigint: true, throwIfNoEntry: false })
    return stat?.isFile() ? { realPath, stat } : null
  } catch (error) {
    if (error?.code === 'TARGET_MISSING' || error?.code === 'TARGET_TYPE') return null
    throw error
  }
}

function sameSourceVersion(before, after) {
  if (after === null || before.realPath !== after.realPath) return false
  const a = before.stat
  const b = after.stat
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs
}

async function findPrefixBoundary(realPath, lastByte, cutoffMs, now) {
  const input = createReadStream(realPath, { end: lastByte })
  let chunkByteOffset = 0
  let lineStartByte = 0
  let lines = 0
  let skipLf = false
  let parts = []
  function canKeepLine() {
    if (parts.length === 0) return false
    const bytes = parts.length === 1 ? parts[0] : Buffer.concat(parts)
    const ts = parsedTsOf(bytes.toString('utf8'))
    return ts !== null && ts >= cutoffMs && ts <= now
  }
  try {
    for await (const chunk of input) {
      let chunkSegmentStart = 0
      if (skipLf && chunk[0] === 10) { // 前一块末尾的 CR 与此 LF 是同一分隔符。
        chunkSegmentStart = 1
        lineStartByte = chunkByteOffset + 1
      }
      skipLf = false
      for (let i = chunkSegmentStart; i < chunk.length; i += 1) {
        const byte = chunk[i]
        if (byte !== 10 && byte !== 13) continue
        if (i > chunkSegmentStart) parts.push(chunk.subarray(chunkSegmentStart, i))
        if (canKeepLine()) return { byteStart: lineStartByte, removedRows: lines }
        parts = []
        lines += 1
        if (byte === 13) {
          if (chunk[i + 1] === 10) i += 1
          else if (i + 1 === chunk.length) skipLf = true
        }
        chunkSegmentStart = i + 1
        lineStartByte = chunkByteOffset + chunkSegmentStart
      }
      if (chunkSegmentStart < chunk.length) parts.push(chunk.subarray(chunkSegmentStart))
      chunkByteOffset += chunk.length
    }
    if (parts.length > 0) {
      if (canKeepLine()) return { byteStart: lineStartByte, removedRows: lines }
      lines += 1
    }
    return { byteStart: null, removedRows: lines }
  } finally {
    await closeInput(input)
  }
}

async function copyFromBoundary(filePath, tmpPath, source, lastByte, start, pathContext) {
  const writeTarget = resolveHostPath(pathContext, filePath, { purpose: PURPOSE })
  const tmpTarget = resolveHostPath(pathContext, tmpPath, { purpose: PURPOSE })
  const writeOptions = { expectedType: 'file', purpose: PURPOSE }
  if (!sameSourceVersion(source, sourceVersion(pathContext, filePath))) return false
  prepareWriteTarget(pathContext, writeTarget, writeOptions)
  prepareWriteTarget(pathContext, tmpTarget, writeOptions)

  const input = start === null ? Readable.from([]) : createReadStream(source.realPath, { start, end: lastByte })
  const writer = createWriteStream(tmpTarget.path, { flags: 'wx' })
  let ownsTemp = false
  let failed = false
  writer.once('open', () => { ownsTemp = true })
  try {
    await pipeline(input, writer)
    // pipeline 等待文件流关闭。复核及替换保持在同一同步执行段，不让同事件循环的追加插入。
    if (!sameSourceVersion(source, sourceVersion(pathContext, filePath))) return false
    prepareWriteTarget(pathContext, writeTarget, writeOptions)
    renameSync(tmpTarget.path, filePath)
    ownsTemp = false
    return true
  } catch (error) {
    failed = true
    throw error
  } finally {
    if (ownsTemp) {
      try { unlinkSync(tmpTarget.path) } catch (error) {
        if (!failed && error?.code !== 'ENOENT') throw error
      }
    }
  }
}

export async function pruneDiagnosticLogs(pathContext, options = {}) {
  const settings = options !== null && typeof options === 'object' ? options : {}
  const now = Number.isFinite(settings.now) ? settings.now : Date.now()
  const root = pathContext !== null && typeof pathContext === 'object' ? pathContext.hostDataRoot : null
  if (typeof root !== 'string' || root === '') return { status: 'skipped', reason: 'no-host-root' }
  const dirTarget = resolveHostPath(pathContext, LOG_DIRECTORY, { purpose: PURPOSE })
  if (!existsSync(dirTarget.path)) return { status: 'skipped', reason: 'no-log-directory' }
  prepareWriteTarget(pathContext, dirTarget, { expectedType: 'directory', purpose: PURPOSE })
  const directory = diagnosticReadTarget(pathContext, dirTarget.path, 'directory')
  const names = readdirSync(directory.realPath).filter((name) => {
    if (!name.endsWith('.jsonl') || EXCLUDED_LOG_FILES.includes(name)) return false
    try {
      diagnosticReadTarget(pathContext, join(dirTarget.path, name), 'file')
      return true
    } catch (error) {
      if (error?.code === 'TARGET_MISSING' || error?.code === 'TARGET_TYPE') return false
      throw error
    }
  }).sort()
  let pruned = 0
  let removedRows = 0
  for (const name of names) {
    const filePath = join(dirTarget.path, name)
    const source = sourceVersion(pathContext, filePath)
    if (source === null || source.stat.size === 0n || source.stat.size > BigInt(Number.MAX_SAFE_INTEGER)) continue
    const lastByte = Number(source.stat.size) - 1
    const cutoffMs = beijingYesterdayCutoffMs(now)
    try {
      const found = await findPrefixBoundary(source.realPath, lastByte, cutoffMs, now)
      if (found.removedRows === 0) continue
      const tmpPath = join(dirTarget.path, name + '.prune-tmp-' + String(process.pid) + '-' + String(Date.now()))
      if (!await copyFromBoundary(filePath, tmpPath, source, lastByte, found.byteStart, pathContext)) continue
      removedRows += found.removedRows
      pruned += 1
    } catch (error) {
      if (error?.code === 'ENOENT' && sourceVersion(pathContext, filePath) === null) continue
      throw error
    }
  }
  return { status: pruned > 0 ? 'pruned' : 'up-to-date', scanned: names.length, pruned, removedRows }
}
