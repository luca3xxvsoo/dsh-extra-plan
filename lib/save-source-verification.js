import { closeSync, fstatSync, openSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { TextDecoder } from 'node:util'
import { PROBE_EVIDENCE_TITLE } from './save-contract.js'
import { LOCATION_RE, canonicalEncodingOf, isLocalAbsoluteFilePath, parseAnchorRange, parseLocation, pathKey, pointIdentity } from './save-plan-shared-checks.js'
import { createPathContext, resolveAbsoluteReadTarget, resolveWorkspacePath, validateAbsoluteReadTarget, validateReadTarget } from './path-policy.js'
import { errorCodeOf } from './runtime-static.js'
import { toolExecutionOf } from './host/tool-execution.js'

// 内部结构化失败标记：只供保存链路分类与账本匹配；所有对外抛错文案保持原样。
function markSourceFailure(error, failure) {
  error.sourceFailure = Object.freeze({ ...failure })
  if (typeof failure.kind === 'string') error.kind = failure.kind
  if (typeof failure.encoding === 'string') error.encoding = failure.encoding
  return error
}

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

// 第三参 additionalWorkspaceRoots 为本次调用的额外工作区根（缺省 []，旧调用行为不变）。
// getPathContext 已给出的上下文保持原字段（hostCapabilities 等）：仅把已有额外根与新额外根
// 交给 createPathContext 规范化、去重；没有额外根时原样返回已有上下文。
// 边界：合并分支只对已有与新额外根做 createPathContext 规范化/去重，不剔除 W/H/installRoot 重叠根；
// 该重叠剔除由调用方（index.js 的 additionalWorkspaceRootsForExec）先经 pathContextFor 同口径完成。
// 无 getPathContext 的回落分支没有 host facts，不承担 W/H/installRoot 重叠剔除。
export function pathContextOf(cwd, getPathContext, additionalWorkspaceRoots = []) {
  const extraRoots = Array.isArray(additionalWorkspaceRoots) ? additionalWorkspaceRoots : []
  if (typeof getPathContext === 'function') {
    const supplied = getPathContext(cwd)
    if (supplied !== undefined && supplied !== null) {
      if (extraRoots.length === 0) return supplied
      const existing = Array.isArray(supplied.additionalWorkspaceRoots) ? supplied.additionalWorkspaceRoots : []
      const mergedCandidates = [...existing, ...extraRoots]
      if (typeof supplied.workspaceRoot === 'string' && supplied.workspaceRoot !== '') {
        const normalized = createPathContext({ workspaceRoot: supplied.workspaceRoot, additionalWorkspaceRoots: mergedCandidates })
        return Object.freeze({ ...supplied, additionalWorkspaceRoots: normalized.additionalWorkspaceRoots })
      }
      const options = { additionalWorkspaceRoots: mergedCandidates }
      if (supplied.hostDataRoot !== undefined && supplied.hostDataRoot !== null) options.hostDataRoot = supplied.hostDataRoot
      if (supplied.hostCapabilities !== undefined) options.hostCapabilities = supplied.hostCapabilities
      return createPathContext(options)
    }
  }
  return createPathContext({ workspaceRoot: cwd, additionalWorkspaceRoots: extraRoots })
}

// 两类路径各自核实目录，绝对目录也使用真实文件系统身份比较目录别名。
export function resolvePlanDirectoryIdentity(pathContext, value, absolute, purpose) {
  const targetOf = (path) => absolute ? resolveAbsoluteReadTarget(path) : resolveWorkspacePath(pathContext, path, { purpose })
  const missingSegments = []
  let target = targetOf(value)
  for (;;) {
    try {
      const directory = absolute
        ? validateAbsoluteReadTarget(target, { expectedType: 'directory' })
        : validateReadTarget(pathContext, target, { expectedType: 'directory', purpose })
      const realDir = absolute && typeof realpathSync.native === 'function' ? realpathSync.native(directory.realPath) : directory.realPath
      return resolve(realDir, ...missingSegments)
    } catch (error) {
      const parent = dirname(target.path)
      if (errorCodeOf(error) !== 'TARGET_MISSING' || parent === target.path) throw error
      missingSegments.unshift(basename(target.path))
      target = targetOf(parent)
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

function sourceCacheKey(targetPath, encoding, absolute) {
  return (absolute ? 'absolute' : 'workspace') + '\u0000' + pathKey(targetPath) + '\u0000' + encoding
}

// 被跳过的读取/解码/NUL 失败可能已在 entry 写入半成品 buffer，或复用了 priorEntries 中同一对象。
// 从本次局部 cache 与共享 prior 中移除同一对象，以及同真实路径同编码的未完成条目（不依赖缓存键的路径别名形态），避免证据核实复用半成品。
function discardIncompleteSourceEntry(cache, priorEntries, entry) {
  const realKey = pathKey(entry.path)
  for (const map of [cache, priorEntries]) {
    if (!(map instanceof Map)) continue
    const keys = []
    for (const [key, value] of map) {
      const incompleteSameFile = value !== null && typeof value === 'object' && value.exists === true && value.text === undefined
        && value.encoding === entry.encoding && pathKey(value.path) === realKey
      if (value === entry || incompleteSameFile) keys.push(key)
    }
    for (const key of keys) map.delete(key)
  }
}

function resolveWorkspaceEntry(pathContext, requestedPath, cache, priorEntries, options) {
  const absolute = isLocalAbsoluteFilePath(requestedPath)
  const target = absolute
    ? resolveAbsoluteReadTarget(requestedPath)
    : resolveWorkspacePath(pathContext, requestedPath, { purpose: 'save-plan-source' })
  const encoding = sourceEncodingOf(options)
  const key = sourceCacheKey(target.path, encoding, absolute)
  if (cache.has(key)) return cache.get(key)
  let readTarget
  try {
    readTarget = absolute
      ? validateAbsoluteReadTarget(target, { expectedType: 'file' })
      : validateReadTarget(pathContext, target, { expectedType: 'file', purpose: 'save-plan-source' })
  } catch (error) {
    if (errorCodeOf(error) !== 'TARGET_MISSING') throw markSourceFailure(new Error('无法读取目标路径：' + requestedPath + '（' + String(error.message || error) + '）'), { kind: 'PATH_POLICY', code: errorCodeOf(error), stage: 'validation' })
    let identityPath
    try {
      const parentPath = dirname(target.path)
      if (parentPath === target.path) throw new Error('找不到可核实的目标父目录')
      const parentIdentity = resolvePlanDirectoryIdentity(pathContext, parentPath, absolute, 'save-plan-source')
      identityPath = resolve(parentIdentity, basename(target.path))
    } catch (identityError) {
      throw markSourceFailure(new Error('无法读取目标路径：' + requestedPath + '（' + String(identityError.message || identityError) + '）'), { kind: 'PATH_POLICY', code: errorCodeOf(identityError), stage: 'validation' })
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
  if (typeof declaredEncoding !== 'string' || declaredEncoding.trim() === '') throw markSourceFailure(new Error('不支持的编码标签：' + (declaredEncoding === undefined || declaredEncoding === null ? '' : String(declaredEncoding))), { kind: 'UNSUPPORTED_ENCODING' })
  let decoder
  try {
    decoder = new TextDecoder(declaredEncoding, { fatal: true })
  } catch {
    throw markSourceFailure(new Error('不支持的编码标签：' + declaredEncoding), { kind: 'UNSUPPORTED_ENCODING' })
  }
  entry.encoding = decoder.encoding
  if (entry.buffer === null) {
    const before = rememberVersion ? sourceVersion(entry.path) : null
    try { entry.buffer = readFileSync(entry.path) } catch (error) { throw markSourceFailure(new Error('无法读取目标文件：' + relativePath + '（' + String(error.message || error) + '）'), { kind: 'READ_FAILED' }) }
    entry.version = before !== null && before === sourceVersion(entry.path) ? before : null
  }
  let text
  try { text = decoder.decode(entry.buffer) } catch { throw markSourceFailure(new Error('源文件无法按 ' + entry.encoding + ' 解码：' + relativePath), { kind: 'DECODE_FAILED', encoding: entry.encoding }) }
  if (text.includes('\u0000')) throw markSourceFailure(new Error('源文件包含 NUL：' + relativePath), { kind: 'NUL_FOUND' })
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
    verify(summary, options) {
      const suppression = options !== null && options !== undefined && typeof options === 'object' ? options.suppression : undefined
      return verifyPlanSourcesWithEntries(summary, pathContext, cache, suppression)
    },
  }
}

// 锚点反查失败的结构化事实：kind 区分分支并带点位 id；可选收集器兼容回调、数组与带 record/push/add 的对象。
function recordAnchorLookupFailure(collector, relativePath, point, kind, extra) {
  if (collector === null || collector === undefined) return
  const fact = { kind, pointId: pointIdentity(point), path: String(relativePath === undefined || relativePath === null ? '' : relativePath) }
  if (extra !== undefined) Object.assign(fact, extra)
  if (typeof collector === 'function') collector(fact)
  else if (Array.isArray(collector)) collector.push(fact)
  else if (typeof collector === 'object') {
    if (typeof collector.record === 'function') collector.record(fact)
    else if (typeof collector.push === 'function') collector.push(fact)
    else if (typeof collector.add === 'function') collector.add(fact)
  }
}

// 只有唯一命中一行才回填修改位置，未命中不猜位置、只报路径与点位。
export function anchorLookupPoint(entry, relativePath, point, collector) {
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
    recordAnchorLookupFailure(collector, relativePath, point, 'ANCHOR_TARGET_MISSING')
    return diagnostics
  }
  let lines
  try {
    lines = strictTextEntry(entry, relativePath, true).lines
  } catch (error) {
    diagnostics.push('锚点未找到：' + label + '（' + String(error !== null && error !== undefined && error.message !== undefined ? error.message : error) + '）')
    const marker = error !== null && typeof error === 'object' && error.sourceFailure !== null && typeof error.sourceFailure === 'object' ? error.sourceFailure : null
    const kind = marker !== null && typeof marker.kind === 'string' ? marker.kind : 'ANCHOR_TEXT_UNAVAILABLE'
    recordAnchorLookupFailure(collector, relativePath, point, kind, marker !== null && marker.encoding !== undefined ? { encoding: marker.encoding } : undefined)
    return diagnostics
  }
  const rangeText = String(point.range ?? '').trim()
  const range = parseAnchorRange(rangeText)
  if (rangeText !== '' && range === null) {
    diagnostics.push('锚点范围无效：' + label + '（' + rangeText + '，文件共 ' + lines.length + ' 行）')
    recordAnchorLookupFailure(collector, relativePath, point, 'ANCHOR_RANGE_SYNTAX_INVALID')
    return diagnostics
  }
  if (range !== null && range.end > lines.length) {
    diagnostics.push('锚点范围无效：' + label + '（' + rangeText + '，文件共 ' + lines.length + ' 行）')
    recordAnchorLookupFailure(collector, relativePath, point, 'ANCHOR_RANGE_OUT_OF_BOUNDS')
    return diagnostics
  }
  const start = range?.start ?? 1
  const end = range?.end ?? lines.length
  const { count, samples } = matchingSourceLines(lines, anchor, start, end)
  if (count === 1) point.location = 'L' + samples[0]
  else if (count > 1) {
    const display = samples.map((line) => 'L' + line).join('、') + (count > samples.length ? ' 等 ' + count + ' 行' : '')
    diagnostics.push('锚点命中多行：' + label + '（' + display + '；请缩小范围）')
    recordAnchorLookupFailure(collector, relativePath, point, 'ANCHOR_MULTI_MATCH', { count })
  } else {
    diagnostics.push('锚点未找到：' + label)
    recordAnchorLookupFailure(collector, relativePath, point, 'ANCHOR_NOT_FOUND')
  }
  return diagnostics
}

function verifyModificationPoint(entry, relativePath, point) {
  const location = String(point.modificationLocation || '').trim()
  const anchor = String(point.anchor || '').trim()
  if (location === '空文件' && anchor === '空文件') {
    if (entry.lines.length !== 0) throw markSourceFailure(new Error('空文件例外要求源文件去 BOM 后为空：' + relativePath), { kind: 'EMPTY_FILE_EXCEPTION' })
    return
  }
  const range = parseLocation(location)
  if (range === null) {
    const safeShape = LOCATION_RE.test(location)
    const reason = safeShape ? '修改位置不是安全正整数区间：' : '修改位置格式无效：'
    throw markSourceFailure(new Error(reason + relativePath + '#' + String(point.id || '')), { kind: safeShape ? 'LOCATION_RANGE_UNSAFE' : 'LOCATION_FORMAT_INVALID' })
  }
  const { start, end } = range
  if (end > entry.lines.length) throw markSourceFailure(new Error('修改位置超出源文件实际行数：' + relativePath + '#' + String(point.id || '') + '（上界 ' + end + '，实际 ' + entry.lines.length + '）'), { kind: 'LOCATION_OUT_OF_BOUNDS' })
  if (anchor === '' || anchor.includes('\n') || anchor.includes('\r')) throw markSourceFailure(new Error('定位锚点必须是非空单行原文：' + relativePath + '#' + String(point.id || '')), { kind: 'ANCHOR_INVALID' })
  const { count } = matchingSourceLines(entry.lines, anchor, start, end)
  if (count !== 1) throw markSourceFailure(new Error('锚点须定位到一行：' + relativePath + '#' + String(point.id || '') + '（命中 ' + count + ' 行）'), { kind: 'ANCHOR_MATCH_COUNT' })
}

// 源核实与证据核实为 save_plan 与草稿工具共用实现，导出复用，禁止复制语义。
export function verifyPlanSources(summary, pathContext) {
  return verifyPlanSourcesWithEntries(summary, pathContext)
}

// 账本匹配只认记录序号、点位/来源 id 与结构化 kind，不读中文诊断文案。
// suppression.records[recordIndex] 由 preparePlanDocuments 构建：
// { pathLexical:boolean, duplicateOwners:Set<owner序号>, blockedPoints:Set<点位id>,
//   generationSourceLexical:Map<点位id,Set<来源下标>>, generationSourceSelf:Map<点位id,Set<来源下标>>,
//   anchorResolveFailure:{kind,code,stage}|null, anchorPointFailures:Map<点位id,Set<kind>> }。
const ANCHOR_TEXT_LOAD_KINDS = new Set(['READ_FAILED', 'DECODE_FAILED', 'NUL_FOUND', 'UNSUPPORTED_ENCODING'])
const ANCHOR_LOCATION_CASCADE_KINDS = Object.freeze(['ANCHOR_NOT_FOUND', 'ANCHOR_MULTI_MATCH', 'ANCHOR_RANGE_SYNTAX_INVALID'])

function anchorKindObserved(record, kind) {
  for (const kinds of record.anchorPointFailures.values()) if (kinds.has(kind)) return true
  return false
}

// 原生 resolve 阶段 path-policy 错误保留 .code 且无重包标记；validation 重包带 sourceFailure。
function isResolveStagePathPolicyError(error) {
  const marker = error !== null && typeof error === 'object' ? error.sourceFailure : undefined
  return (marker === undefined || marker === null) && errorCodeOf(error) !== ''
}

function isSourceTextLoadCascade(record, error) {
  const marker = error !== null && typeof error === 'object' ? error.sourceFailure : undefined
  if (marker === undefined || marker === null || !ANCHOR_TEXT_LOAD_KINDS.has(marker.kind)) return false
  return anchorKindObserved(record, marker.kind)
}

// 范围越界保留锚点诊断，只抑制同点位派生的空位置错误。
function isLocationFormatCascade(record, point, error) {
  const marker = error !== null && typeof error === 'object' ? error.sourceFailure : undefined
  if (marker === undefined || marker === null || marker.kind !== 'LOCATION_FORMAT_INVALID') return false
  const pointId = pointIdentity(point)
  if (record.blockedPoints.has(pointId)) return true
  const kinds = record.anchorPointFailures.get(pointId)
  return kinds !== undefined && (ANCHOR_LOCATION_CASCADE_KINDS.some((kind) => kinds.has(kind))
    || (point.modificationLocation === '' && kinds.has('ANCHOR_RANGE_OUT_OF_BOUNDS')))
}

function verifyPlanSourcesWithEntries(summary, pathContext, priorEntries, suppression) {
  const cache = new Map()
  const targetOwners = new Map()
  const ledgerRecords = suppression !== null && suppression !== undefined && typeof suppression === 'object' && Array.isArray(suppression.records) ? suppression.records : null
  let recordIndex = -1
  const verifyFile = (fileRecord) => {
    recordIndex += 1
    const record = ledgerRecords === null ? null : (ledgerRecords[recordIndex] ?? null)
    const operation = String(fileRecord.operation || '')
    // 锚点阶段已对同一记录 resolve 失败：源核实对该记录是级联，跳过并继续后续记录。
    if (record !== null && record.anchorResolveFailure !== null && record.anchorResolveFailure !== undefined) return
    const options = { encoding: fileRecord.encoding }
    let entry = null
    try {
      entry = resolveWorkspaceEntry(pathContext, fileRecord.path, cache, priorEntries, options)
    } catch (error) {
      // D1：规范层已报路径词法且这里仍是 resolve 阶段 path-policy 拒绝时，源层不再复述目标自身错误。
      const targetLexicalCascade = record !== null && record.pathLexical === true && isResolveStagePathPolicyError(error)
      if (!targetLexicalCascade) throw error
      // create/delete/modify 的目标不可解析则没有可继续的独立核实；generate 的目标仅跳过依赖它的比较，来源仍逐项核实。
      if (operation !== '生成') return
    }
    const targetResolved = entry !== null
    const targetKey = targetResolved ? pathKey(entry.path) : null
    if (targetResolved) {
      const first = targetOwners.get(targetKey)
      if (first !== undefined) {
        const suppressedDuplicate = record !== null && record.duplicateOwners.has(first.ordinal)
        if (!suppressedDuplicate) throw new Error('多个文件记录指向同一真实目标：' + first.path + ' 与 ' + fileRecord.path)
        // 重复目标已由规范层重复 pathKey 诊断说明；继续核实本记录自身的操作错误。
      } else {
        targetOwners.set(targetKey, { ordinal: recordIndex, path: fileRecord.path })
      }
    }
    if (operation === '新建') {
      if (entry.exists) throw new Error('新建目标已存在：' + fileRecord.path)
      return
    }
    if (operation === '删除' || operation === '修改') {
      if (!entry.exists) {
        // 锚点阶段已报目标不存在：源层同一缺失是级联，结束本记录。
        if (record !== null && anchorKindObserved(record, 'ANCHOR_TARGET_MISSING')) return
        throw new Error('目标文件不存在：' + fileRecord.path)
      }
      if (operation === '修改') {
        // 无有效编码只跳过正文核实，独立的目标错误仍应报告。
        if (canonicalEncodingOf(fileRecord.encoding) === null) return
        let textEntry
        try {
          textEntry = strictTextEntry(entry, fileRecord.path)
        } catch (error) {
          // 锚点阶段已报同一读取/解码/NUL 失败：源层不再复述并结束本记录。
          if (record !== null && isSourceTextLoadCascade(record, error)) {
            discardIncompleteSourceEntry(cache, priorEntries, entry)
            return
          }
          throw error
        }
        for (const point of fileRecord.points || []) {
          try {
            verifyModificationPoint(textEntry, fileRecord.path, point)
          } catch (error) {
            // 点位 location 格式级联只跳过该点；后续点位的独立错误继续检查。
            if (record !== null && isLocationFormatCascade(record, point, error)) continue
            throw error
          }
        }
      }
      return
    }
    if (operation === '生成') {
      for (const point of fileRecord.points || []) {
        const pointId = pointIdentity(point)
        const lexicalSources = record === null ? undefined : record.generationSourceLexical.get(pointId)
        const selfSources = record === null ? undefined : record.generationSourceSelf.get(pointId)
        const sources = point.generationSources || []
        for (let sourceIndex = 0; sourceIndex < sources.length; sourceIndex += 1) {
          const source = sources[sourceIndex]
          // 规范层已报该来源自指：该来源的源核实整体是级联，仅跳过此来源。
          if (selfSources !== undefined && selfSources.has(sourceIndex)) continue
          const lexicalIssue = lexicalSources !== undefined && lexicalSources.has(sourceIndex)
          let sourceEntry
          try {
            sourceEntry = resolveWorkspaceEntry(pathContext, source, cache, undefined, options)
          } catch (error) {
            // 规范层已报来源路径词法且这里仍是 resolve 阶段 path-policy 拒绝：仅跳过该来源。
            if (lexicalIssue && isResolveStagePathPolicyError(error)) continue
            throw error
          }
          if (!sourceEntry.exists) throw new Error('生成来源文件不存在：' + source)
          // 目标因 D1 未解析时无法做产物自指比较，仅跳过这一目标依赖项；来源自身的存在性/解析错误仍照常抛出。
          if (entry !== null && entry.exists && pathKey(sourceEntry.path) === targetKey) throw new Error('生成来源不得指向产物：' + source)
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
