import { closeSync, fstatSync, openSync, readFileSync, readSync, statSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { TextDecoder } from 'node:util'
import { PROBE_EVIDENCE_TITLE } from './save-contract.js'
import { LOCATION_RE, canonicalEncodingOf, isLocalAbsoluteFilePath, parseAnchorRange, parseLocation, pathKey } from './save-plan-shared-checks.js'
import { createPathContext, resolveAbsoluteReadTarget, resolveWorkspacePath, validateAbsoluteReadTarget, validateReadTarget } from './path-policy.js'
import { errorCodeOf } from './runtime-static.js'
import { toolExecutionOf } from './host/tool-execution.js'

// 证据错误用 JSON.stringify 展示引用，必要时追加非权威的装饰提示。
// 提示只检查下方诊断字符集的首字符；成对清洗在 save-contract.js，
// 文件名中的单侧装饰保持不变，供存在性校验使用。
const PROBE_REF_DECOR_RE = /^[`*_"'<>[\]()（）「」【】『』，。；：！？、|]/
function probeRefDecorationHint(ref) {
  return PROBE_REF_DECOR_RE.test(ref) ? '（疑似含 Markdown 装饰；引用证据请使用裸路径，每条单独一行）' : ''
}

// 仅读取会话头部工作区，不计算目录、短名或工件 base。
export function cwdOf(exec) {
  // agent 只经 DTO 取（agentRef），不再直读执行对象的 agent 字段；缺失语义沿用「undefined 即未提供」。
  const agentRef = toolExecutionOf(exec).agentRef
  const session = agentRef !== undefined && agentRef !== null ? agentRef.session : undefined
  const header = session !== undefined && session !== null && session.header !== undefined && session.header !== null ? session.header : undefined
  return header !== undefined && typeof header.cwd === 'string' ? header.cwd : ''
}

export function pathContextOf(cwd, getPathContext) {
  if (typeof getPathContext === 'function') {
    const supplied = getPathContext(cwd)
    if (supplied !== undefined && supplied !== null) return supplied
  }
  return createPathContext({ workspaceRoot: cwd })
}

function resolveMissingWorkspaceIdentity(pathContext, target) {
  const missingSegments = []
  let missingPath = target.path
  for (;;) {
    const parentPath = dirname(missingPath)
    missingSegments.unshift(basename(missingPath))
    const parentTarget = resolveWorkspacePath(pathContext, parentPath, { purpose: 'save-plan-source' })
    try {
      const parent = validateReadTarget(pathContext, parentTarget, { expectedType: 'directory', purpose: 'save-plan-source' })
      return resolve(parent.realPath, ...missingSegments)
    } catch (error) {
      if (errorCodeOf(error) !== 'TARGET_MISSING') throw error
      missingPath = parentPath
    }
  }
}

// 只有同一请求、路径重新授权且版本可核实时，才复用反查阶段读取的内容。
function sourceVersion(realPath) {
  try {
    const stat = statSync(realPath, { bigint: true })
    if (!stat.isFile() || stat.ino === 0n || stat.mtimeNs === 0n || stat.ctimeNs === 0n) return null
    return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
  } catch {
    return null
  }
}

function sourceEncodingOf(options) {
  const value = options !== null && options !== undefined && typeof options === 'object' ? options.encoding : undefined
  const canonical = canonicalEncodingOf(value)
  if (canonical !== null) return canonical
  return typeof value === 'string' ? value : ''
}

function sourceCacheKey(targetPath, encoding) {
  return pathKey(targetPath) + '\u0000' + encoding
}

function resolveWorkspaceEntry(pathContext, requestedPath, cache, priorEntries, options) {
  const absolute = isLocalAbsoluteFilePath(requestedPath)
  const target = absolute
    ? resolveAbsoluteReadTarget(requestedPath)
    : resolveWorkspacePath(pathContext, requestedPath, { purpose: 'save-plan-source' })
  const encoding = sourceEncodingOf(options)
  const key = sourceCacheKey(target.path, encoding)
  if (cache.has(key)) return cache.get(key)
  let readTarget
  try {
    readTarget = absolute
      ? validateAbsoluteReadTarget(target, { expectedType: 'file' })
      : validateReadTarget(pathContext, target, { expectedType: 'file', purpose: 'save-plan-source' })
  } catch (error) {
    if (errorCodeOf(error) !== 'TARGET_MISSING') throw new Error('无法读取目标路径：' + requestedPath + '（' + String(error.message || error) + '）')
    if (absolute) {
      const entry = { exists: false, path: target.path, encoding, buffer: null, text: undefined, lines: undefined }
      cache.set(key, entry)
      return entry
    }
    let identityPath
    try {
      identityPath = resolveMissingWorkspaceIdentity(pathContext, target)
    } catch (identityError) {
      throw new Error('无法读取目标路径：' + requestedPath + '（' + String(identityError.message || identityError) + '）')
    }
    const entry = { exists: false, path: identityPath, encoding, buffer: null, text: undefined, lines: undefined }
    cache.set(key, entry)
    return entry
  }
  const prior = priorEntries?.get(key)
  const version = prior?.version != null ? sourceVersion(readTarget.realPath) : null
  if (version !== null && prior?.path === readTarget.realPath && prior.encoding === encoding && prior.version === version) {
    cache.set(key, prior)
    return prior
  }
  // 已验证的文件条目先只记录存在性和身份；正文由实际使用方加载。
  const entry = { exists: true, path: readTarget.realPath, encoding, buffer: null, text: undefined, lines: undefined, version: null }
  cache.set(key, entry)
  return entry
}

function strictTextEntry(entry, relativePath, rememberVersion = false) {
  if (entry.text !== undefined) return entry
  const declaredEncoding = entry.encoding
  if (typeof declaredEncoding !== 'string' || declaredEncoding.trim() === '') throw new Error('不支持的编码标签：' + (declaredEncoding === undefined || declaredEncoding === null ? '' : String(declaredEncoding)))
  let decoder
  try {
    decoder = new TextDecoder(declaredEncoding, { fatal: true })
  } catch {
    throw new Error('不支持的编码标签：' + declaredEncoding)
  }
  entry.encoding = decoder.encoding
  if (entry.buffer === null) {
    const before = rememberVersion ? sourceVersion(entry.path) : null
    try { entry.buffer = readFileSync(entry.path) } catch (error) { throw new Error('无法读取目标文件：' + relativePath + '（' + String(error.message || error) + '）') }
    entry.version = before !== null && before === sourceVersion(entry.path) ? before : null
  }
  let text
  try { text = decoder.decode(entry.buffer) } catch { throw new Error('源文件无法按 ' + entry.encoding + ' 解码：' + relativePath) }
  if (text.includes('\u0000')) throw new Error('源文件包含 NUL：' + relativePath)
  if (text.startsWith('\uFEFF')) text = text.slice(1)
  text = text.replace(/\r\n?/g, '\n')
  const lines = text === '' ? [] : text.split('\n')
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  entry.text = text
  entry.lines = lines
  return entry
}

// 同一原文在一行中出现多次也只定位到一行；两阶段共用命中规则。
function matchingSourceLines(lines, anchor, start, end) {
  let count = 0
  const samples = []
  for (let line = start; line <= end; line += 1) {
    if (!lines[line - 1].includes(anchor)) continue
    count += 1
    if (samples.length < 8) samples.push(line)
  }
  return { count, samples }
}

export function createSourceEntryResolver(pathContext) {
  const cache = new Map()
  return {
    resolve(relativePath, options) {
      return resolveWorkspaceEntry(pathContext, relativePath, cache, undefined, options)
    },
    verify(summary) {
      return verifyPlanSourcesWithEntries(summary, pathContext, cache)
    },
  }
}

// 相似度=最长公共子序列长度/两串较长者长度；用于「锚点未找到」时给出最相似候选行。
function similarityRatio(left, right, firstRow, secondRow) {
  const longer = Math.max(left.length, right.length)
  if (longer === 0) return 0
  let previous = firstRow
  let current = secondRow
  previous.fill(0)
  for (let i = 1; i <= left.length; i += 1) {
    current[0] = 0
    for (let j = 1; j <= right.length; j += 1) {
      current[j] = left[i - 1] === right[j - 1] ? previous[j - 1] + 1 : Math.max(previous[j], current[j - 1])
    }
    const spare = previous
    previous = current
    current = spare
  }
  return previous[right.length] / longer
}

function closestSourceLines(lines, anchor, start, end) {
  const previewLimit = 160
  const anchorPreview = anchor.slice(0, previewLimit)
  // 每次搜索共用两行；预览最多 160 个码元，因此评分单元不会溢出。
  const firstRow = new Uint16Array(anchorPreview.length + 1)
  const secondRow = new Uint16Array(anchorPreview.length + 1)
  const scored = []
  for (let line = start; line <= end; line += 1) {
    const source = lines[line - 1]
    if (source === '') continue
    const preview = source.slice(0, previewLimit)
    scored.push({ line, text: source.length > previewLimit ? preview + '…' : preview, score: similarityRatio(preview, anchorPreview, firstRow, secondRow) })
    scored.sort((left, right) => right.score - left.score || left.line - right.line)
    if (scored.length > 3) scored.pop()
  }
  return scored
}

// 只有明确命中一行才回填；候选仅供核读，不写作修改位置。
export function anchorLookupPoint(entry, relativePath, point) {
  const diagnostics = []
  if (point === null || point === undefined) return diagnostics
  const label = String(relativePath === undefined || relativePath === null ? '' : relativePath) + '#' + String(point.id || '')
  const anchor = String(point.anchor === undefined || point.anchor === null ? '' : point.anchor).trim()
  if (anchor === '') return diagnostics
  if (anchor === '空文件') {
    point.location = '空文件'
    return diagnostics
  }
  if (entry === null || entry === undefined || entry.exists !== true) {
    diagnostics.push('锚点未找到：' + label + '（目标文件不存在，无法反查行号）')
    return diagnostics
  }
  let lines
  try {
    lines = strictTextEntry(entry, relativePath, true).lines
  } catch (error) {
    diagnostics.push('锚点未找到：' + label + '（' + String(error !== null && error !== undefined && error.message !== undefined ? error.message : error) + '）')
    return diagnostics
  }
  const rangeText = String(point.range ?? '').trim()
  const range = parseAnchorRange(rangeText)
  if ((rangeText !== '' && range === null) || (range !== null && range.end > lines.length)) {
    diagnostics.push('锚点范围无效：' + label + '（' + rangeText + '，文件共 ' + lines.length + ' 行）')
    return diagnostics
  }
  const start = range?.start ?? 1
  const end = range?.end ?? lines.length
  const { count, samples } = matchingSourceLines(lines, anchor, start, end)
  if (count === 1) point.location = 'L' + samples[0]
  else if (count > 1) {
    const display = samples.map((line) => 'L' + line).join('、') + (count > samples.length ? ' 等 ' + count + ' 行' : '')
    diagnostics.push('锚点命中多行：' + label + '（' + display + '；请缩小范围）')
  } else {
    const candidates = closestSourceLines(lines, anchor, start, end)
    const detail = candidates.map((candidate) => '；候选 L' + candidate.line + '：' + candidate.text).join('')
    diagnostics.push('锚点未找到：' + label + detail)
  }
  return diagnostics
}

function verifyModificationPoint(entry, relativePath, point) {
  const location = String(point.modificationLocation || '').trim()
  const anchor = String(point.anchor || '').trim()
  if (location === '空文件' && anchor === '空文件') {
    if (entry.lines.length !== 0) throw new Error('空文件例外要求源文件去 BOM 后为空：' + relativePath)
    return
  }
  const range = parseLocation(location)
  if (range === null) {
    const reason = LOCATION_RE.test(location) ? '修改位置不是安全正整数区间：' : '修改位置格式无效：'
    throw new Error(reason + relativePath + '#' + String(point.id || ''))
  }
  const { start, end } = range
  if (end > entry.lines.length) throw new Error('修改位置超出源文件实际行数：' + relativePath + '#' + String(point.id || '') + '（上界 ' + end + '，实际 ' + entry.lines.length + '）')
  if (anchor === '' || anchor.includes('\n') || anchor.includes('\r')) throw new Error('定位锚点必须是非空单行原文：' + relativePath + '#' + String(point.id || ''))
  const { count } = matchingSourceLines(entry.lines, anchor, start, end)
  if (count !== 1) throw new Error('锚点须定位到一行：' + relativePath + '#' + String(point.id || '') + '（命中 ' + count + ' 行）')
}

// 源核实与证据核实为 save_plan 与草稿工具共用实现，导出复用，禁止复制语义。
export function verifyPlanSources(summary, pathContext) {
  return verifyPlanSourcesWithEntries(summary, pathContext)
}

function verifyPlanSourcesWithEntries(summary, pathContext, priorEntries) {
  const cache = new Map()
  const targetOwners = new Map()
  const verifyFile = (fileRecord) => {
    const operation = String(fileRecord.operation || '')
    // 修改记录的声明编码先经 spec/合同校验；缺失或不支持时不按默认编码解码，也不重复产生源核实失败。
    if (operation === '修改' && canonicalEncodingOf(fileRecord.encoding) === null) return
    const options = { encoding: fileRecord.encoding }
    const entry = resolveWorkspaceEntry(pathContext, fileRecord.path, cache, priorEntries, options)
    const targetKey = pathKey(entry.path)
    const firstPath = targetOwners.get(targetKey)
    if (firstPath !== undefined) throw new Error('多个文件记录指向同一真实目标：' + firstPath + ' 与 ' + fileRecord.path)
    targetOwners.set(targetKey, fileRecord.path)
    if (operation === '新建') {
      if (entry.exists) throw new Error('新建目标已存在：' + fileRecord.path)
      return
    }
    if (operation === '删除' || operation === '修改') {
      if (!entry.exists) throw new Error('目标文件不存在：' + fileRecord.path)
      if (operation === '修改') {
        const textEntry = strictTextEntry(entry, fileRecord.path)
        for (const point of fileRecord.points || []) verifyModificationPoint(textEntry, fileRecord.path, point)
      }
      return
    }
    if (operation === '生成') {
      for (const point of fileRecord.points || []) {
        for (const source of point.generationSources || []) {
          const sourceEntry = resolveWorkspaceEntry(pathContext, source, cache, undefined, options)
          if (!sourceEntry.exists) throw new Error('生成来源文件不存在：' + source)
          if (entry.exists && pathKey(sourceEntry.path) === targetKey) throw new Error('生成来源不得指向产物：' + source)
        }
      }
    }
  }
  for (const task of summary.tasks || []) for (const fileRecord of task.fileRecords || []) verifyFile(fileRecord)
  if (summary.closure !== null && summary.closure !== undefined) for (const fileRecord of summary.closure.fileRecords || []) verifyFile(fileRecord)
  return { cache }
}

const PROBE_EVIDENCE_HEAD_BYTES = 4096

// 只判断文档类型。忽略前导 BOM 和空行，但不从正文、后续标题或截断行推断类型。
export function isProbeEvidenceReport(buffer, hasMore = buffer.length > PROBE_EVIDENCE_HEAD_BYTES) {
  const lines = buffer.toString('utf8', 0, PROBE_EVIDENCE_HEAD_BYTES).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
  const index = lines.findIndex((line) => line.trim() !== '')
  if (index < 0 || (index === lines.length - 1 && hasMore)) return false
  const heading = /^ {0,3}#[ \t]+(.+)$/.exec(lines[index])
  if (heading === null) return false
  const title = heading[1].trim()
  if (title === PROBE_EVIDENCE_TITLE) return true
  return title.startsWith(PROBE_EVIDENCE_TITLE) && /^(?:（[^（）]+）|\([^()]+\))$/.test(title.slice(PROBE_EVIDENCE_TITLE.length))
}

function readProbeEvidenceReport(realPath) {
  const fd = openSync(realPath, 'r')
  try {
    const head = Buffer.alloc(PROBE_EVIDENCE_HEAD_BYTES)
    let length = 0
    while (length < head.length) {
      const count = readSync(fd, head, length, head.length - length, length)
      if (count === 0) break
      length += count
    }
    // 满窗时同一描述符给出 EOF 边界，不读取第 4097 字节。
    const hasMore = length === head.length && fstatSync(fd).size > length
    return isProbeEvidenceReport(head.subarray(0, length), hasMore)
  } finally {
    closeSync(fd)
  }
}

export function verifyProbeEvidenceRef(reference, sourceState, pathContext, toolLabel = 'save_plan') {
  // 前缀由调用方指定：非空才拼「label: 」；空串表示外层调用方已带工具名，不得重复拼。
  const labelPrefix = typeof toolLabel === 'string' && toolLabel !== '' ? toolLabel + ': ' : ''
  // 【探查者已核实】只引用工作区内的探查证据报告，解析仍按工作区根并做根内校验。
  const target = resolveWorkspacePath(pathContext, reference, { purpose: 'probe-evidence' })
  let readTarget
  try {
    readTarget = validateReadTarget(pathContext, target, { expectedType: 'file', purpose: 'probe-evidence' })
  } catch (error) {
    if (errorCodeOf(error) === 'TARGET_MISSING') throw new Error(labelPrefix + '【探查者已核实】证据文件不存在：' + JSON.stringify(reference) + probeRefDecorationHint(reference))
    throw new Error(labelPrefix + '【探查者已核实】证据文件无法读取：' + JSON.stringify(reference) + '（' + String(error.message || error) + '）')
  }
  const realPath = readTarget.realPath
  const key = pathKey(realPath)
  const evidenceCache = (sourceState.probeEvidenceCache ??= new Map())
  let classification = evidenceCache.get(key)
  if (classification?.path !== realPath) {
    const sourceEntry = Array.from(sourceState.cache.values()).find((entry) => entry?.path === realPath && entry.buffer !== null)
    let isReport
    try {
      isReport = sourceEntry !== undefined
        ? isProbeEvidenceReport(sourceEntry.buffer)
        : readProbeEvidenceReport(realPath)
    } catch (error) {
      throw new Error(labelPrefix + '【探查者已核实】证据文件无法读取：' + JSON.stringify(reference) + '（' + String(error.message || error) + '）')
    }
    classification = { path: realPath, isReport }
    evidenceCache.set(key, classification)
  }
  if (!classification.isReport) throw new Error(labelPrefix + '【探查者已核实】证据文件缺「' + PROBE_EVIDENCE_TITLE + '」标题：' + JSON.stringify(reference))
}

// 方括号包裹的未探查/待确认标记：命中返回匹配文本，未命中返回 null。
// save_plan 与 edit_plan_draft 共用同一判定与同一时机（合同校验之前），否则草稿工具会
// 旁路 save_plan 的未探查拒绝，把带标记的方案转正。
const UNEXPLORED_MARKER_RE = /【[^】]*(?:未探查|待确认)[^】]*】/
export function unexploredMarkerOf(plan) {
  if (typeof plan !== 'string') return null
  const matched = UNEXPLORED_MARKER_RE.exec(plan)
  return matched === null ? null : matched[0]
}
