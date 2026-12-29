import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { getWorkspaceRoot } from './workspace-paths.mjs'
import { createPathContext, prepareWriteTarget, resolveWorkspacePath, validateReadTarget } from '../../lib/path-policy.js'

export const OUTPUT_MODES = Object.freeze({
  COMPACT: 'compact',
  VERBOSE: 'verbose',
  FULL: 'full',
})

function digest(value) {
  return createHash('sha256').update(String(value), 'utf8').digest('hex')
}

function normalize(value, seen = new WeakSet()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value)
  if (typeof value === 'bigint') return String(value) + 'n'
  if (typeof value === 'undefined') return undefined
  if (typeof value === 'function') return '[Function]'
  if (typeof value !== 'object') return String(value)
  if (seen.has(value)) return '[Circular]'
  seen.add(value)
  try {
    if (Array.isArray(value)) return value.map((item) => normalize(item, seen))
    const out = Object.create(null)
    for (const key of Object.keys(value).sort()) {
      const item = normalize(value[key], seen)
      if (item !== undefined) out[key] = item
    }
    return out
  } finally {
    seen.delete(value)
  }
}

export function stableStringify(value) {
  const normalized = normalize(value)
  const text = JSON.stringify(normalized)
  return text === undefined ? String(value) : text
}

// 参数口径：--output-mode（含 = 形式）至多出现一次且每个值都必须是 compact|verbose|full；
// --full/--verbose 可重复出现并保持 full 优先于 verbose，也优先于显式值。
export function parseOutputMode(argv = []) {
  const args = Array.isArray(argv) ? argv.map((item) => String(item)) : []
  let explicit
  let explicitSeen = false
  const setExplicit = (value) => {
    if (value === undefined) throw new Error('test-output: --output-mode requires compact|verbose|full')
    if (!Object.values(OUTPUT_MODES).includes(value)) throw new Error('test-output: invalid output mode: ' + value)
    if (explicitSeen) throw new Error('test-output: duplicate output mode option')
    explicitSeen = true
    explicit = value
  }
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--output-mode') {
      index += 1
      setExplicit(args[index])
    } else if (arg.startsWith('--output-mode=')) {
      setExplicit(arg.slice('--output-mode='.length))
    }
  }
  if (args.includes('--full') || explicit === OUTPUT_MODES.FULL) return OUTPUT_MODES.FULL
  if (args.includes('--verbose') || explicit === OUTPUT_MODES.VERBOSE) return OUTPUT_MODES.VERBOSE
  return OUTPUT_MODES.COMPACT
}

export function summarizeValue(value, options = {}) {
  const maxString = Number.isInteger(options.maxString) ? options.maxString : 160
  const maxKeys = Number.isInteger(options.maxKeys) ? options.maxKeys : 32
  const maxKeyLength = Number.isInteger(options.maxKeyLength) ? options.maxKeyLength : 80
  if (typeof value === 'string') {
    if (value.length <= maxString) return value
    return { type: 'string', length: value.length, sha256: digest(value), preview: value.slice(0, maxString) }
  }
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) return { type: 'array', count: value.length }
  const keys = Object.keys(value).sort()
  return { type: 'object', keyCount: keys.length, keys: keys.slice(0, maxKeys).map((key) => key.length <= maxKeyLength ? key : key.slice(0, maxKeyLength) + '…(len=' + key.length + ',sha256=' + digest(key).slice(0, 12) + ')'), truncatedKeys: Math.max(0, keys.length - maxKeys) }
}

// 有界输出：每个 emitter 独立计数，只在首次超行时提示一次；不修改全局状态。
export function createBoundedEmitter(options = {}) {
  const config = options !== null && typeof options === 'object' ? options : {}
  const maxLines = Number.isInteger(config.maxLines) && config.maxLines > 0 ? config.maxLines : 200
  const maxLineLength = Number.isInteger(config.maxLineLength) && config.maxLineLength > 0 ? config.maxLineLength : 1000
  let lineCount = 0
  let limitSignaled = false
  return function emit(text, sink = console.log) {
    if (lineCount < maxLines) {
      lineCount += 1
      const line = String(text)
      sink(line.length > maxLineLength ? line.slice(0, maxLineLength) + '…' : line)
      return true
    }
    if (!limitSignaled) {
      limitSignaled = true
      sink('OUTPUT-LIMIT: further lines suppressed after the ' + maxLines + '-line limit')
      return false
    }
    return false
  }
}

export function assertionLine(mode, ok, label, expected, actual) {
  const prefix = (ok ? 'PASS' : 'FAIL') + '  ' + label
  if (ok && mode === OUTPUT_MODES.COMPACT) return ''
  if (ok && mode === OUTPUT_MODES.VERBOSE) return prefix
  return prefix + '  (期望 ' + stableStringify(expected) + ', 实际 ' + stableStringify(actual) + ')'
}

export function createOutput(options = {}) {
  const mode = options.mode || parseOutputMode(options.argv === undefined ? process.argv.slice(2) : options.argv)
  const write = typeof options.write === 'function' ? options.write : (line) => console.log(line)
  const errorWrite = typeof options.errorWrite === 'function' ? options.errorWrite : (line) => console.error(line)
  const track = options.write === undefined && options.errorWrite === undefined
  const emit = (line, error = false) => {
    if (line === undefined || line === null || line === '') return
    ;(error ? errorWrite : write)(String(line))
  }
  const assertion = (ok, label, expected, actual) => {
    const line = assertionLine(mode, ok, label, expected, actual)
    if (!ok && track) recordTestAnomaly('FAIL', label, '实际：' + stableStringify(actual), { detail: { expected, actual }, legacy: line })
    emit(line, !ok)
    return ok
  }
  const structured = (label, fullValue, compactValue = summarizeValue(fullValue), options2 = {}) => {
    const isFailure = options2.failure === true || options2.success === false
    const value = mode === OUTPUT_MODES.FULL || isFailure ? fullValue : compactValue
    emit(label + ' ' + stableStringify(value), options2.error === true)
    return value
  }
  const detail = (line, options2 = {}) => {
    if (mode === OUTPUT_MODES.FULL || options2.always === true) emit(line, options2.error === true)
  }
  const marker = (state, value) => {
    const text = typeof value === 'string' ? value : stableStringify(value)
    const line = state + '  ' + text
    if (track && (state === 'FAIL' || state === 'INCOMPLETE')) {
      recordTestAnomaly(state, value?.scope ?? value?.id ?? '', value?.reason ?? value?.message ?? text, { detail: value, legacy: line })
    }
    emit(line, state === 'FAIL')
  }
  const summary = (pass, fail, extras = {}) => {
    const parts = ['通过 ' + pass, '失败 ' + fail]
    if (extras.skip !== undefined) parts.push('跳过 ' + extras.skip)
    if (extras.human !== undefined) parts.push('HUMAN ' + extras.human)
    if (extras.incomplete !== undefined) parts.push('未完成 ' + extras.incomplete)
    emit('\n' + parts.join(', '))
  }
  return Object.freeze({ mode, emit, error: (line) => emit(line, true), assertion, structured, detail, marker, summary })
}

const WORKSPACE_CONTEXT = createPathContext({ workspaceRoot: resolve(getWorkspaceRoot()) })

let diagnosticPath
let diagnosticSequence = 0
let diagnosticUnavailable = false

// 与呈现保留量无关。仅父收集器验证过的子脚本批次写入这一旁路。
export function recordTestAnomaly(state, location, reason, options = {}) {
  const entry = process.argv[1]
  const target = process.env.DSH_TEST_DIAGNOSTICS
  if (diagnosticUnavailable || !target || !entry || process.env.DSH_TEST_RAW_ENTRY !== pathToFileURL(entry).href) return
  try {
    if (diagnosticPath === undefined) {
      if (basename(target) !== 'anomalies.jsonl') throw new Error('异常索引文件名无效')
      const prepared = prepareOutputFile(target, 'test-anomalies')
      if (!prepared.exists) throw new Error('当前运行的异常索引不存在')
      diagnosticPath = prepared.path
    }
    const item = { seq: ++diagnosticSequence, state, location, reason, detail: options.detail, legacy: options.legacy }
    appendFileSync(diagnosticPath, stableStringify(item) + '\n', 'utf8')
  } catch (error) {
    diagnosticUnavailable = true
    console.error('INCOMPLETE  异常索引写入失败：' + (error?.message ?? String(error)))
  }
}

function workspaceTarget(value, label) {
  if (typeof value !== 'string' || value.trim() === '') throw new Error('test-output: ' + label + ' must be a non-empty path')
  return resolveWorkspacePath(WORKSPACE_CONTEXT, value, { purpose: label })
}

function workspacePathOf(value, label) {
  return workspaceTarget(value, label).path
}

function prepareOutputDirectory(directory, label) {
  const target = workspaceTarget(directory, label)
  try {
    return prepareWriteTarget(WORKSPACE_CONTEXT, target, { expectedType: 'directory' })
  } catch (error) {
    if (error?.code !== 'TARGET_MISSING') throw error
    return prepareWriteTarget(WORKSPACE_CONTEXT, target, { expectedType: 'file' })
  }
}

function prepareOutputFile(filePath, label) {
  const target = workspaceTarget(filePath, label)
  return prepareWriteTarget(WORKSPACE_CONTEXT, target, { expectedType: 'file' })
}

function contentEvidence(content) {
  return { bytes: Buffer.byteLength(content, 'utf8'), lines: content === '' ? 0 : content.split(/\r?\n/).length - (content.endsWith('\n') ? 1 : 0), sha256: digest(content) }
}

export function fileEvidence(filePath) {
  const safeFilePath = workspacePathOf(filePath, 'fileEvidence path')
  const readTarget = validateReadTarget(WORKSPACE_CONTEXT, safeFilePath, { kind: 'workspace', expectedType: 'file' })
  const content = readFileSync(readTarget.path, 'utf8')
  return { path: filePath, ...contentEvidence(content) }
}

export function writeRawEvidence(options) {
  const directory = workspacePathOf(options?.directory, 'raw evidence directory')
  const baseName = options?.baseName
  if (typeof baseName !== 'string' || baseName === '') throw new Error('test-output: raw directory and baseName are required')
  prepareOutputDirectory(directory, 'raw evidence directory')
  mkdirSync(directory, { recursive: true })
  prepareOutputDirectory(directory, 'raw evidence directory after mkdir')
  const bytesOf = (value) => Buffer.isBuffer(value) ? value : Buffer.from(String(value === undefined ? '' : value), 'utf8')
  const entries = [['stdout', bytesOf(options.stdout)], ['stderr', bytesOf(options.stderr)]]
  const files = []
  for (const [channel, content] of entries) {
    const filePath = workspacePathOf(join(directory, baseName + '.' + channel + '.raw.log'), 'raw evidence file')
    const writeTarget = prepareOutputFile(filePath, 'raw evidence file')
    writeFileSync(writeTarget.path, content, { flag: options.exclusive === true ? 'wx' : 'w' })
    files.push({ channel, path: filePath, ...byteEvidence(content) })
  }
  const combined = Buffer.concat(entries.map((entry) => entry[1]))
  return { files, ...byteEvidence(combined) }
}

export function byteEvidence(buffer) {
  const text = buffer.toString('utf8')
  return { bytes: buffer.length, lines: text === '' ? 0 : text.split(/\r?\n/).length - (text.endsWith('\n') ? 1 : 0), sha256: createHash('sha256').update(buffer).digest('hex') }
}

export function sha256Text(value) {
  return digest(value)
}
