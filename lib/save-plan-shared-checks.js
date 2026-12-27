// save_plan 共享纯检查真源：路径、工作目录、资源、依赖、检查引用、定位与编号常量的唯一实现。
// 只做字符串判断与解析，不读盘、不渲染、不 import 解析器或规范模块，供 spec 与校验两侧共同消费。
import { posix, win32 } from 'node:path'

const GROUP_RE = /^G[1-9]\d*$/
const REVIEW_GROUP_RE = /^R[1-9]\d*$/

const FILE_OPERATION_RE = /^(修改|新建|删除|生成)$/
const MODIFICATION_POINT_RE = /^M[1-9]\d*$/
const LOCATION_RE = /^L([1-9]\d*)(?:-([1-9]\d*))?$/
const ANCHOR_RANGE_RE = /^L?([1-9]\d*)(?:-L?([1-9]\d*))?$/
const EMPTY_FILE_MARKER = '空文件'
const DUPLICATE_CHECK_MESSAGE = '不同检查 ID 不得重复定义相同的取证方式、工作目录和检查行；请合并并复用同一检查 ID'

function isPlaceholderAnchor(value) {
  return /^(?:整个文件|相关逻辑|执行时再找|待确认|待定|占位|TODO|TBD|…+)$/i.test(String(value).trim())
}

function isAcceptancePlaceholder(value) {
  const normalized = String(value).trim().replace(/[。；;，,：:]+$/g, '').trim()
  return /^(?:同方案|同上|同前|按方案|见方案|同前文|按上文|M[1-9]\d*|…+|略|从略|略过)$/.test(normalized)
}

function parseLineRange(value, pattern) {
  if (typeof value !== 'string') return null
  const match = pattern.exec(value.trim())
  if (match === null) return null
  const start = Number(match[1])
  const end = match[2] === undefined ? start : Number(match[2])
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start) return null
  return { start, end }
}

function parseLocation(value) {
  return parseLineRange(value, LOCATION_RE)
}

function parseAnchorRange(value) {
  return parseLineRange(value, ANCHOR_RANGE_RE)
}

function pointIdentity(point) {
  return point === null || point === undefined ? '' : String(point.id || '')
}

function isMarkdownWrapped(path) {
  if (path.includes(String.fromCharCode(96))) return true
  const pairs = [
    ['<', '>'], ['[', ']'], ['(', ')'], ['{', '}'], ['「', '」'], ['『', '』'], ['【', '】'], ['《', '》'],
    ['（', '）'], ['“', '”'], ['"', '"'], ["'", "'"]
  ]
  for (const [open, close] of pairs) if (path.startsWith(open) && path.endsWith(close)) return true
  if (/^\*{1,2}.+\*{1,2}$/.test(path)) return true
  if (/^_{1,2}.+_{1,2}$/.test(path)) return true
  if (/^!?\[[^\]]+\]\([^)]*\)$/.test(path)) return true
  return false
}

function pathIssue(value) {
  if (typeof value !== 'string' || value.trim() === '') return '路径不能为空'
  const path = value.trim()
  if (/(?:#|:|\s+)(?:L)?[1-9]\d*(?:-[1-9]\d*)?$/.test(path)) return '拒绝把行号拼进路径，行号必须写在修改位置字段'
  if (/^[A-Za-z]:/.test(path)) return '拒绝盘符路径，必须使用工作区相对路径'
  if (/^[\\/]/.test(path)) return '拒绝绝对路径，必须使用工作区相对路径'
  if (path.includes('\\')) return '拒绝反斜杠路径，只使用正斜杠'
  if (path.endsWith('/')) return '拒绝尾斜杠，文件路径必须是文件路径'
  const segments = path.split('/')
  if (segments.some((segment) => segment === '')) return '拒绝空路径段'
  if (segments.some((segment) => segment === '.' || segment === '..')) return '拒绝点段路径'
  if (isMarkdownWrapped(path)) return '拒绝 Markdown 包裹，路径必须是裸相对路径'
  return null
}

function isWindowsPlatform(options) {
  if (options !== undefined && options !== null && typeof options.platform === 'string') return options.platform === 'win32'
  return process.platform === 'win32'
}

function isLocalAbsoluteFilePath(value, options) {
  if (typeof value !== 'string') return false
  const path = value.trim()
  if (isWindowsPlatform(options)) return /^[A-Za-z]:[\\/]/.test(path)
  return path.startsWith('/') && !path.startsWith('//')
}

function referencePathIssue(value, options, directory = false) {
  if (typeof value !== 'string' || value.trim() === '') return '路径不能为空'
  if (/[\u0000-\u001f\u007f]/.test(value)) return '拒绝包含控制字符的路径'
  const path = value.trim()
  if (/(?:#|:|\s+)(?:L)?[1-9]\d*(?:-[1-9]\d*)?$/.test(path)) return '拒绝把行号拼进路径，行号必须写在修改位置字段'
  if (isMarkdownWrapped(path)) return '拒绝 Markdown 包裹，路径必须是裸路径'
  const dollarVariable = directory ? /(?:^|[\\/])\$(?:\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)/ : /\$(?:\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)/
  if (/%[A-Za-z_][A-Za-z0-9_]*%/.test(path) || dollarVariable.test(path)) return '拒绝环境变量字面量，请写明实际路径'
  if (path.startsWith('~') || /(?:^|[\\/])~(?:[\\/]|$)/.test(path)) return '拒绝家目录写法，请写明实际路径'
  if (/^[\\/]{2}/.test(path)) return '拒绝 UNC/网络路径，必须是工作区相对路径或本机明确绝对路径'
  const windows = isWindowsPlatform(options)
  let absolute = false
  let remainder = path
  if (windows) {
    if (/^[A-Za-z]:[\\/]/.test(path)) {
      absolute = true
      remainder = path.slice(3)
    } else if (/^[A-Za-z]:/.test(path)) {
      return '拒绝盘符相对路径，必须写明完整盘符绝对路径'
    } else if (/^[\\/]/.test(path)) {
      return 'Windows 绝对路径必须从盘符开始'
    } else if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) {
      return '拒绝 URI/协议路径，请写实际文件路径'
    }
  } else if (path.startsWith('/')) {
    absolute = true
    remainder = path.slice(1)
  } else if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) {
    return '拒绝 URI/协议路径，请写实际文件路径'
  }
  if (absolute) {
    if (directory && remainder === '') return null
    if (/[\\/]$/.test(path)) return '拒绝尾斜杠，文件路径必须是文件路径'
    if (!windows && path.includes('\\')) return '拒绝反斜杠路径，只使用正斜杠'
    const segments = (windows ? remainder.replace(/\\/g, '/') : remainder).split('/')
    if (segments.some((segment) => segment === '')) return '拒绝空路径段'
    if (segments.some((segment) => segment === '.' || segment === '..')) return '拒绝点段路径'
    return null
  }
  if (path.includes('\\')) return '拒绝反斜杠路径，只使用正斜杠'
  if (path.endsWith('/')) return '拒绝尾斜杠，文件路径必须是文件路径'
  const segments = path.split('/')
  if (segments.some((segment) => segment === '')) return '拒绝空路径段'
  if (segments.some((segment) => segment === '.' || segment === '..')) return '拒绝点段路径'
  return null
}

function canonicalEncodingOf(value) {
  if (typeof value !== 'string' || value.trim() === '') return null
  try {
    return new TextDecoder(value, { fatal: true }).encoding
  } catch {
    return null
  }
}

function workdirIssue(value, options) {
  if (typeof value !== 'string' || value.trim() === '') return '工作目录不能为空'
  if (value.trim() === '.' && !/[\u0000-\u001f\u007f]/.test(value)) return null
  return referencePathIssue(value, options, true)
}

function platformIsCaseInsensitive(options) {
  if (options !== undefined && options !== null && typeof options.platform === 'string') return options.platform === 'win32'
  if (options !== undefined && options !== null && typeof options.caseInsensitive === 'boolean') return options.caseInsensitive
  return process.platform === 'win32'
}

function pathKey(path, options) {
  const normalized = String(path).replace(/\\/g, '/')
  return platformIsCaseInsensitive(options) ? normalized.toLowerCase() : normalized
}

function workdirKey(value, options) {
  const root = options?.workspaceRoot
  if (!isLocalAbsoluteFilePath(root, options)) return pathKey(value, options)
  const paths = isWindowsPlatform(options) ? win32 : posix
  return pathKey(paths.resolve(root.trim(), value), options)
}

function parseDependencies(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw === '无') return { ids: [], issue: null }
  if (raw === '') return { ids: [], issue: '依赖必须是“无”或以[任务N]组成的列表' }
  const parts = raw.split(/[、,，;；]+/).map((part) => part.trim()).filter((part) => part !== '')
  if (parts.length === 0 || parts.some((part) => !/^\[任务[1-9]\d*\]$/.test(part))) return { ids: [], issue: '依赖必须是“无”或以[任务N]组成的列表' }
  const ids = parts.map((part) => Number(part.match(/^\[任务([1-9]\d*)\]$/)[1]))
  if (new Set(ids).size !== ids.length) return { ids, issue: '依赖列表不得重复任务 ID' }
  return { ids, issue: null }
}

function parseResources(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw === '无') return { ids: [], issue: null }
  if (raw === '') return { ids: [], issue: '独占资源字段不能为空或写“无”' }
  const parts = raw.split(/[,，]/).map((part) => part.trim())
  if (parts.some((part) => part === '' || part === '无')) return { ids: [], issue: '独占资源必须是“无”或逗号分隔的非空稳定标识' }
  if (new Set(parts).size !== parts.length) return { ids: parts, issue: '独占资源标识不得重复' }
  return { ids: parts, issue: null }
}

function parseCheckRefs(value) {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (raw === '') return { ids: [], issue: '正式验收必须引用一个或多个[检查N]' }
  const parts = raw.split(/[、,，;；\s]+/).map((part) => part.trim()).filter((part) => part !== '')
  if (parts.length === 0 || parts.some((part) => !/^\[检查[1-9]\d*\]$/.test(part))) return { ids: [], issue: '正式验收必须是一个或多个[检查N]引用列表' }
  const ids = parts.map((part) => Number(part.match(/^\[检查([1-9]\d*)\]$/)[1]))
  if (new Set(ids).size !== ids.length) return { ids, issue: '正式验收引用列表不得重复检查 ID' }
  return { ids, issue: null }
}

export {
  DUPLICATE_CHECK_MESSAGE,
  EMPTY_FILE_MARKER,
  FILE_OPERATION_RE,
  GROUP_RE,
  LOCATION_RE,
  MODIFICATION_POINT_RE,
  REVIEW_GROUP_RE,
  canonicalEncodingOf,
  isAcceptancePlaceholder,
  isLocalAbsoluteFilePath,
  isPlaceholderAnchor,
  parseAnchorRange,
  parseCheckRefs,
  parseDependencies,
  parseLocation,
  parseResources,
  pathIssue,
  pathKey,
  platformIsCaseInsensitive,
  pointIdentity,
  referencePathIssue,
  workdirIssue,
  workdirKey,
}
