#!/usr/bin/env node
// 代码地图生成.mjs — 增量同步结构并保留人工描述。
// --strict 拒绝未解决的疑似遗漏；--check 只读比对文件总览、函数索引和导航。
// 稳定键 = 相对路径 + 函数名 + 同名出现顺序。
import { readFileSync, writeFileSync, existsSync, readdirSync, lstatSync, realpathSync, mkdirSync } from 'node:fs'
import { join, resolve, relative, dirname, isAbsolute } from 'node:path'
import { getWorkspaceRoot } from '../_shared/workspace-paths.mjs'

// ---------- 常量与参数 ----------
const NL = String.fromCharCode(10)
const CR = String.fromCharCode(13)
const BS = String.fromCharCode(92)
const realpathNativeSync = typeof realpathSync.native === 'function' ? realpathSync.native : realpathSync
// 正则字面量识别：/ 之前的「有效前字符」∈ 该集合，或前一个词 ∈ 关键字集合 → 视作正则起始
const REGEX_BEFORE_CHARS = new Set(['(', ',', '=', ':', '[', '!', '&', '|', '?', '{', '}', ';', '+', '-', '*', '%', '<', '>', '^', '~'])
const REGEX_BEFORE_WORDS = new Set(['return', 'typeof', 'case', 'in', 'of', 'do', 'else', 'yield', 'await', 'void', 'delete', 'new', 'instanceof', 'default'])
// 定义区间收尾判据：无花括号表达式的后续行若「以语句关键字开头或为 } 」→ 属于下一条语句，不算本定义
const STATEMENT_START_RE = /^(?:const|let|var|return|console|await|if|for|while|try|throw|export|import|function|class|switch|do|break|continue|default)\b/
// 「无分号表达式延续行」判据：以「名字(」开头且名字不是关键字/控制流 → 属于下一条表达式语句，
// 不得被 findEndLine 的 lastOpen 吞入本定义区间（如单行箭头函数后紧跟裸调用语句）。
const CALL_START_RE = /^([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*\(/
const CONTINUATION_CHARS = '&|+-*/%.,=?:<>('
function parseArgs(argv) {
  const options = new Map()
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i]
    if (!['--check', '--strict', '--full', '--roots', '--map'].includes(flag)) throw new Error('未知参数：' + flag)
    if (options.has(flag)) throw new Error('重复参数：' + flag)
    if (flag === '--roots' || flag === '--map') {
      const value = argv[++i]
      if (!value || !value.trim() || value.startsWith('-')) throw new Error(flag + ' 缺少有效值')
      if (flag === '--roots' && value.split(',').some((root) => !root.trim() || root.trim().startsWith('-'))) throw new Error('--roots 含空根或选项')
      options.set(flag, value)
    } else options.set(flag, true)
  }
  return options
}
let options
try { options = parseArgs(process.argv.slice(2)) } catch (error) {
  console.error('[参数错误] ' + error.message)
  process.exit(1)
}
const STRICT = options.has('--strict')
const CHECK = options.has('--check')
const FULL = options.has('--full')
// W 由共享结构锚定确定，不受启动 cwd 或脚本外部目录影响。
const PROJECT_ROOT = resolve(getWorkspaceRoot())

function within(root, candidate) {
  const child = relative(resolve(root), resolve(candidate)).split('\\').join('/')
  return child === '' || (child !== '..' && !child.startsWith('../') && !/^[A-Za-z]:/.test(child))
}

function validateWorkspaceInput(value, label) {
  const raw = String(value === undefined || value === null ? '' : value).trim()
  if (raw === '') throw new Error(label + ' 不能为空')
  if (raw.includes(String.fromCharCode(0))) throw new Error(label + ' 含 NUL')
  if (/(?:%[A-Za-z_][A-Za-z0-9_]*%)/.test(raw) || /(?:^|[\\/])\$(?:\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)/.test(raw) || raw.startsWith('~')) throw new Error(label + ' 拒绝变量或家目录缩写')
  if (/^[A-Za-z]:[^\\/]/.test(raw)) throw new Error(label + ' 拒绝 drive-relative 路径')
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(raw) && !/^[A-Za-z]:[\\/]/.test(raw)) throw new Error(label + ' 拒绝URI/协议路径')
  const candidate = isAbsolute(raw) ? resolve(raw) : resolve(PROJECT_ROOT, raw)
  if (!within(PROJECT_ROOT, candidate)) throw new Error(label + ' 超出当前工作区 W')
  assertWorkspaceChain(candidate, label)
  return candidate
}

function samePath(left, right) {
  const a = resolve(left)
  const b = resolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

function assertWorkspaceChain(candidate, label) {
  const root = resolve(PROJECT_ROOT)
  let rootReal
  try { rootReal = realpathNativeSync(root) } catch (error) { throw new Error('当前工作区 W 不可解析：' + (error.code || String(error))) }
  let cursor = resolve(candidate)
  while (true) {
    let stat
    try { stat = lstatSync(cursor) } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw new Error(label + ' 路径探查失败：' + (error.code || String(error)))
      const parent = dirname(cursor)
      if (parent === cursor) throw new Error(label + ' 父链未到达 W')
      cursor = parent
      continue
    }
    let real
    try { real = realpathNativeSync(cursor) } catch (error) { throw new Error(label + ' 真实路径不可解析：' + (error.code || String(error))) }
    if (!within(rootReal, real)) throw new Error(label + ' 真实路径越出 W')
    if (!samePath(cursor, root) && (stat.isSymbolicLink() || !samePath(real, cursor))) throw new Error(label + ' 不跟随工作区链接')
    if (samePath(cursor, root)) return
    const parent = dirname(cursor)
    if (parent === cursor) throw new Error(label + ' 未到达 W')
    cursor = parent
  }
}

function assertWorkspaceLayout() {
  assertWorkspaceChain(PROJECT_ROOT, 'W')
  for (const name of ['pe-test']) {
    const marker = join(PROJECT_ROOT, name)
    assertWorkspaceChain(marker, 'W/' + name)
    let stat
    try { stat = lstatSync(marker) } catch (error) { throw new Error('W/' + name + ' 不可读取：' + (error.code || String(error))) }
    if (!stat.isDirectory()) throw new Error('W/' + name + ' 必须是目录')
  }
  const packageFile = join(PROJECT_ROOT, 'package.json')
  assertWorkspaceChain(packageFile, 'W/package.json')
  let packageMeta
  try { packageMeta = JSON.parse(readFileSync(packageFile, 'utf8')) } catch (error) { throw new Error('W/package.json 不可解析：' + (error.code || String(error))) }
  if (packageMeta === null || typeof packageMeta !== 'object' || packageMeta.name !== 'dsh-extra-plan') throw new Error('W/package.json 包身份不符：' + (packageMeta !== null && typeof packageMeta === 'object' ? String(packageMeta.name) : 'null'))
  for (const name of ['index.js', 'cordis.patch.yml']) {
    const marker = join(PROJECT_ROOT, name)
    assertWorkspaceChain(marker, 'W/' + name)
    let stat
    try { stat = lstatSync(marker) } catch (error) { throw new Error('W/' + name + ' 不可读取：' + (error.code || String(error))) }
    if (!stat.isFile()) throw new Error('W/' + name + ' 必须是文件')
  }
}

assertWorkspaceLayout()
const ROOTS = (options.get('--roots') ?? 'index.js,lib,scripts,pe-test/_shared').split(',').map((value) => validateWorkspaceInput(value, '--roots'))
const MAP_PATH = validateWorkspaceInput(options.get('--map') ?? 'pe-test/docs/ai-代码地图.md', '--map')

// ---------- 源码文件收集 ----------
const SKIP_DIRS = new Set(['node_modules', '.git', '.extra-plan'])
const pathKey = (path) => process.platform === 'win32' ? path.toLowerCase() : path
function collectJsFiles(dir, out, seenDirs) {
  assertWorkspaceChain(dir, '源码根')
  const key = pathKey(realpathNativeSync(dir))
  if (seenDirs.has(key)) return
  seenDirs.add(key)
  let names
  try { names = readdirSync(dir, { withFileTypes: true }) } catch (error) { throw new Error('源码根不可读：' + dir + '；' + (error.code || String(error))) }
  for (const entry of names) {
    const name = entry.name
    const p = join(dir, name)
    let st
    try { st = lstatSync(p) } catch (error) { throw new Error('源码路径不可读：' + p + '；' + (error.code || String(error))) }
    let real
    try { real = realpathNativeSync(p) } catch (error) { throw new Error('源码路径真实路径不可解析：' + p + '；' + (error.code || String(error))) }
    if (st.isSymbolicLink() || !samePath(real, p)) throw new Error('源码扫描拒绝链接：' + p)
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(name) && !name.startsWith('backup-')) collectJsFiles(p, out, seenDirs)
    } else if (st.isFile() && (name.endsWith('.js') || name.endsWith('.mjs'))) {
      out.set(pathKey(real), real)
    }
  }
}
const sourcePaths = new Map()
const seenDirs = new Set()
for (const r of ROOTS) {
  let stat
  try { stat = lstatSync(r) } catch (error) { throw new Error('源码根不存在：' + r + '；' + (error.code || String(error))) }
  if (stat.isFile()) {
    const real = realpathNativeSync(r)
    sourcePaths.set(pathKey(real), real)
    continue
  }
  if (!stat.isDirectory()) throw new Error('源码根必须是目录：' + r)
  collectJsFiles(r, sourcePaths, seenDirs)
}
const sourceRows = [...sourcePaths.values()].map((file) => ({ file, rel: relative(PROJECT_ROOT, file).split(BS).join('/') }))
sourceRows.sort((a, b) => a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0)

// ---------- 括号配对（遮罩字符串与注释后） ----------
function maskCode(text) {
  const chars = text.split('')
  const n = chars.length
  const templateQuote = String.fromCharCode(96)
  const frames = [{ template: false, depth: 0 }]
  let i = 0
  let literalEnd = -1
  const blank = (a, b) => { for (let k = a; k <= b && k < n; k += 1) if (chars[k] !== NL && chars[k] !== CR) chars[k] = ' ' }
  while (i < n) {
    const ch = text[i]
    const frame = frames.at(-1)
    if (frame.template) {
      if (ch === BS) { blank(i, i + 1); i += 2; continue }
      if (ch === templateQuote) { chars[i++] = ')'; frames.pop(); continue }
      if (ch === '$' && text[i + 1] === '{') {
        blank(i, i)
        frames.push({ template: false, depth: 1 })
        i += 2
        continue
      }
      blank(i, i)
      i += 1
      continue
    }
    if (ch === templateQuote) {
      // 两端保留表达式配平标记，插值花括号及其中的代码留在原位。
      chars[i++] = '('
      frames.push({ template: true, depth: 0 })
      continue
    }
    if (frame.depth > 0) {
      if (ch === '{') frame.depth += 1
      else if (ch === '}' && --frame.depth === 0) { frames.pop(); i += 1; continue }
    }
    if (ch === '"' || ch === "'") {
      let j = i + 1
      while (j < n) { if (text[j] === BS) { j += 2; continue } if (text[j] === ch) break; j += 1 }
      blank(i, j)
      literalEnd = j
      i = j + 1
      continue
    }
    if (ch === '/' && i + 1 < n && chars[i + 1] === '/') {
      let j = i; while (j < n && chars[j] !== NL) j += 1
      blank(i, j - 1); i = j; continue
    }
    if (ch === '/' && i + 1 < n && chars[i + 1] === '*') {
      let j = i + 2
      while (j + 1 < n && !(chars[j] === '*' && chars[j + 1] === '/')) j += 1
      blank(i, j + 1 < n ? j + 1 : n - 1); i = j + 2; continue
    }
    if (ch === '/') {
      let k = i - 1
      while (k >= 0 && (chars[k] === ' ' || chars[k] === '\t' || chars[k] === NL || chars[k] === CR)) k -= 1
      let regexOk = k < 0
      if (!regexOk) {
        const prev = chars[k]
        if (REGEX_BEFORE_CHARS.has(prev)) regexOk = true
        else if (/[A-Za-z0-9_$]/.test(prev)) {
          const e = k
          while (k >= 0 && /[A-Za-z0-9_$]/.test(chars[k])) k -= 1
          regexOk = REGEX_BEFORE_WORDS.has(chars.slice(k + 1, e + 1).join(''))
        }
      }
      if (regexOk && k >= literalEnd) {
        let j = i + 1
        let inClass = false
        while (j < n) {
          const c = text[j]
          if (c === BS) { j += 2; continue }
          if (c === NL || c === CR) break
          if (inClass) { if (c === ']') inClass = false }
          else if (c === '[') inClass = true
          else if (c === '/') break
          j += 1
        }
        if (j < n && text[j] === '/') {
          while (/[a-z]/i.test(text[j + 1] ?? '')) j += 1
          blank(i, j)
          literalEnd = j
          i = j + 1
          continue
        }
      }
    }
    i += 1
  }
  return chars.join('')
}
// startCol：定义行内「函数体起花括号」的列偏移（findEndLine 传 braceCol）。
// 缺省从第 0 列起扫会把默认参数 options = {} 或解构参数 { askTool } 的第一个花括号
// 误判为函数体起括号 → endLine 塌回起始行（如 createRunCodeStatic 仅记 L37）。
function braceEndLine(lines, masked, braceStart, startCol) {
  const n = lines.length
  const first = typeof startCol === 'number' && startCol >= 0 ? startCol : 0
  let depth = 0
  for (let li = braceStart; li < n; li += 1) {
    const line = masked[li]
    for (let ci = li === braceStart ? first : 0; ci < line.length; ci += 1) {
      const ch = line[ci]
      if (ch === '{') depth += 1
      else if (ch === '}') { depth -= 1; if (depth === 0) return li + 1 }
    }
  }
  return n
}
// 定义区间收尾：优先「定义语句自身的语句终结符」（顶层 ; ——括号/方括号深度 0），
// 其次「定义语句自身的顶层 {」→ 走括号配平（父函数内嵌子函数时不会被下一函数的行号截断），
// 两者在下一函数起始行之前都没出现（如无分号的多行箭头）→ 收尾到「下一函数行 − 1」。
// limitIdx：下一个函数定义的起始行索引（0-based）；无下一函数时传 lines.length。
function isStatementStart(line) {
  const t = line.replace(/^[ \t]+/, '')
  if (t === '') return false
  if (t[0] === '}') return true
  if (STATEMENT_START_RE.test(t)) return true
  const call = CALL_START_RE.exec(t)
  return call !== null && !KEYWORDS.has(call[1])
}
function findEndLine(lines, masked, startIdx, limitIdx) {
  const n = lines.length
  const rawLimit = typeof limitIdx === 'number' ? limitIdx : n
  const limit = Math.max(startIdx + 1, Math.min(rawLimit, n))
  let braceStart = -1
  let braceCol = -1
  let semiLine = -1
  let lastOpen = -1 // 最后一个「属于本表达式」的行：无花括号表达式的收尾依据
  let paren = 0
  let bracket = 0
  let prevCont = false
  for (let li = startIdx; li < limit; li += 1) {
    const line = masked[li]
    if (li > startIdx && paren === 0 && bracket === 0 && !prevCont && isStatementStart(line)) break
    let touched = false
    for (let ci = 0; ci < line.length; ci += 1) {
      const ch = line[ci]
      if (paren === 0 && bracket === 0 && ch === '{') { braceStart = li; braceCol = ci; break }
      if (paren === 0 && bracket === 0 && ch === ';') { semiLine = li; break }
      if (ch === '(') { paren += 1; touched = true }
      else if (ch === ')') { paren -= 1; touched = true }
      else if (ch === '[') { bracket += 1; touched = true }
      else if (ch === ']') { bracket -= 1; touched = true }
    }
    if (touched || prevCont) lastOpen = li
    // 续行判定必须用「原始行」：遮罩会把字符串字面量变成尾部空格，=== 'x' 会被误看成以 = 结尾
    const orig = typeof lines[li] === 'string' ? lines[li].replace(/[ \t]+$/, '') : ''
    // 定义首行完整性收尾：首行扫描后括号/方括号深度归零、未遇体花括号与分号、原始行尾为 ','，
    // 说明是一行式属性箭头（如 key: (x) => expr,），',' 是字面量属性分隔符而非表达式延续；
    // 直接单行收尾，阻断 prevCont 链把下一条属性/收尾行/语句吞入区间（represent L28-39 类缺陷）。
    if (li === startIdx && paren === 0 && bracket === 0 && braceStart === -1 && semiLine === -1 &&
        orig !== '' && orig[orig.length - 1] === ',') {
      return startIdx + 1
    }
    // 空行/纯注释行（遮罩后为空行或全空白行）不算续行：续行态在此中断。
    // 否则注释行尾的 '/'（除法续行字符集成员）与上一行尾的 ')' 会把续行态带过空行与注释，
    // 压制下一条语句的 break，使单行箭头函数被吞成多行区间（isMode L8 → L8-19 的根因）。
    prevCont = orig !== '' && line.trim() !== '' && CONTINUATION_CHARS.indexOf(orig[orig.length - 1]) !== -1
    if (braceStart !== -1 || semiLine !== -1) break
  }
  if (braceStart !== -1) return braceEndLine(lines, masked, braceStart, braceCol)
  if (semiLine !== -1) return semiLine + 1
  if (lastOpen !== -1) return lastOpen + 1
  return startIdx + 1
}

// ---------- 函数提取（正则零反斜杠：空白用 [ \t]，词字符用 [A-Za-z0-9_$]） ----------
const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'do', 'else', 'try', 'export', 'await', 'async', 'finally'])
const WS = ' \t'
const RE_SETS = [
  // 口径 = 「一切名字绑定到函数体的定义」，任意缩进（与反向计数器同口径，不再需要任何例外清单）。
  // function 形态：补 default，支持 export default function NAME 与具名生成器；普通声明要求空白，生成器允许星号两侧空白。
  { kind: 'function', re: new RegExp('^[' + WS + ']*(?:export[' + WS + ']+)?(?:default[' + WS + ']+)?(?:async[' + WS + ']+)?function(?:[' + WS + ']+|[' + WS + ']*\\*[' + WS + ']*)([A-Za-z_$][A-Za-z0-9_$]*)[' + WS + ']*\\(', 'd') },
  // 形态收紧：RHS 必须是 function / (…) => / name =>（原先只看 '=' 后是不是 '('，会把 const base = (a?b:c)+d 误当函数）
  { kind: 'const', re: new RegExp('^[' + WS + ']*(?:export[' + WS + ']+)?(?:const|let|var)[' + WS + ']+([A-Za-z_$][A-Za-z0-9_$]*)[' + WS + ']*=[' + WS + ']*(?:async[' + WS + ']+)?(?:function[' + WS + '(]|\\(.*\\)[' + WS + ']*=>|[A-Za-z_$][A-Za-z0-9_$]*[' + WS + ']*=>)', 'd') },
  // class 缩进容差：原写死 (?:  )?（仅 0/2 空格），tab 与 1/3/4 空格缩进的 class 漏收 → 改用 [ \t]*。
  { kind: 'class', re: new RegExp('^[' + WS + ']*(?:export[' + WS + ']+)?class[' + WS + ']+([A-Za-z_$][A-Za-z0-9_$]*)', 'd') },
  // method 形态：去掉列 0 限制并加 async/get/set 前缀容差，覆盖对象方法、类方法、缩进方法。
  // 实参表收紧：括号内出现 function / => 说明是「调用点把函数字面量当实参」
  // （如 `setDraft(function (prev) {…})`、`renderControl(a, b, function (next) {…})`），
  // 其后的 `{` 属于回调体而非方法体，`\([^)]*\)` 会把整段实参贪婪吃进来冒充方法定义 → 必须排除。
  // 真定义（`render(args, value) {` / `get plannerModel() {`）实参表内不含函数字面量，不受影响。
  { kind: 'method', re: new RegExp('^[' + WS + ']*(?:async[' + WS + ']+)?(?:get[' + WS + ']+|set[' + WS + ']+)?([A-Za-z_$][A-Za-z0-9_$]*)[' + WS + ']*\\((?!.*(?:function|=>))[^)]*\\)[' + WS + ']*\\{', 'd') },
  // property 形态：对象属性绑定函数（`key: (…) =>` / `key: name =>` / `key: async (…) =>` / `key: function (…)`），
  // 不误收 `foo: 1`（要求 `:` 后必须是箭头函数或 function）。
  { kind: 'property', re: new RegExp('^[' + WS + ']*([A-Za-z_$][A-Za-z0-9_$]*)[' + WS + ']*:[' + WS + ']*(?:async[' + WS + ']+)?(?:(?:\\([^)]*\\)|[A-Za-z_$][A-Za-z0-9_$]*)[' + WS + ']*=>|function[' + WS + '(])', 'd') },
]
function extractFunctions(lines, maskedLines) {
  const hits = []
  for (const [index, masked] of maskedLines.entries()) {
    const seen = new Set()
    for (const { kind, re } of RE_SETS) {
      const m = re.exec(masked)
      if (!m || (kind === 'method' && KEYWORDS.has(m[1]))) continue
      const col = m.indices[1][0] + 1
      const key = col + '|' + m[1]
      if (seen.has(key)) continue
      seen.add(key)
      hits.push({ name: m[1], line: index + 1, col })
    }
  }
  hits.sort((a, b) => a.line - b.line || a.col - b.col)
  for (const [i, hit] of hits.entries()) {
    hit.endLine = findEndLine(lines, maskedLines, hit.line - 1, (hits[i + 1]?.line ?? lines.length + 1) - 1)
  }
  return hits
}

// ---------- 反向计数校验（宽特征独立数一遍，抓「静默漏检」） ----------
// 与抽取器不同：任意缩进都算、只认「名字绑定」形态（function NAME / function* NAME / const|let|var NAME = (…)=> | = function），
// 因此调用回调（.map((x) => …)）与括号表达式（const x = (a ? b : c) + d）不会误报。
const DEF_FN_LINE = /^[ \t]*(?:export[ \t]+)?(?:default[ \t]+)?(?:async[ \t]+)?function(?:[ \t]+|[ \t]*\*[ \t]*)([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*\(/d
const DEF_CONST_LINE = /^[ \t]*(?:export[ \t]+)?(?:const|let|var)[ \t]+([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*=[ \t]*(?:async[ \t]+)?(?:(?:\(.*\)|[A-Za-z_$][A-Za-z0-9_$]*)[ \t]*=>|function[ \t(])/d
// 与 RE_SETS 的 property/method 形态一一对应（硬性要求：进抽取器的形态必须同步进计数器，
// 否则「抽取器已收录、计数器数不出」的形态不会触发 [疑似漏检]，漏检依然静默）。
const DEF_PROPERTY_LINE = /^[ \t]*([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*:[ \t]*(?:async[ \t]+)?(?:(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)[ \t]*=>|function[ \t(])/d
// method 计数器同步收紧（与 RE_SETS.method 逐字同口径）：实参表含 function / => 的是调用点，不算定义。
// 只收紧抽取器不收紧计数器，会让这 5 条调用点被数成「计入数不出」→ 反而新增假 [疑似漏检]。
const DEF_METHOD_LINE = /^[ \t]*(?:async[ \t]+)?(?:get[ \t]+|set[ \t]+)?([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*\((?!.*(?:function|=>))[^)]*\)[ \t]*\{/d
function collectDefCandidates(lines) {
  const found = []
  for (const [index, line] of lines.entries()) {
    const m = DEF_FN_LINE.exec(line) || DEF_CONST_LINE.exec(line)
      || DEF_PROPERTY_LINE.exec(line) || DEF_METHOD_LINE.exec(line)
    if (m && !KEYWORDS.has(m[1])) found.push({ name: m[1], line: index + 1, col: m.indices[1][0] + 1 })
  }
  return found
}

function unmatchedCandidates(extracted, candidates) {
  const keyOf = ({ line, col, name }) => line + ':' + col + ':' + name
  const remaining = new Map()
  for (const hit of extracted) {
    const key = keyOf(hit)
    remaining.set(key, (remaining.get(key) ?? 0) + 1)
  }
  return candidates.filter((candidate) => {
    const key = keyOf(candidate)
    const n = remaining.get(key) ?? 0
    if (n === 0) return true
    remaining.set(key, n - 1)
    return false
  })
}

// ---------- 读取/解析已有地图 ----------
function parseOldMap(text) {
  const byKey = new Map() // key = 文件路径|函数名 → 行数组（同名函数按地图内出现顺序存，逐个配对）
  const fileDesc = new Map()
  const fileCounts = new Map()
  const fileIssues = []
  let hasFileTable = false
  let inFuncTable = false
  let inFileTable = false
  for (const line of text.split(NL)) {
    if (line === '| 文件 | 函数 | 行号 | 功能描述 | 备注 |') { inFuncTable = true; inFileTable = false; continue }
    if (line === '| 文件 | 行数 | 说明 |') {
      if (hasFileTable) fileIssues.push('[文件总览格式] 出现重复总览表')
      hasFileTable = true
      inFileTable = true
      inFuncTable = false
      continue
    }
    if (!line.startsWith('|')) { inFuncTable = false; inFileTable = false; continue }
    if (inFuncTable) {
      const cells = line.split('|').map((s) => s.trim())
      if (cells.length >= 6 && cells[1] && cells[2] && !cells[1].startsWith(':')) {
        const key = cells[1] + '|' + cells[2]
        const row = { desc: cells[4] || '', note: cells[5] || '', oldRange: cells[3] }
        const list = byKey.get(key)
        if (list === undefined) byKey.set(key, [row])
        else list.push(row)
      }
      continue
    }
    if (inFileTable) {
      const cells = line.split('|').map((s) => s.trim())
      const path = cells[1]
      if (/^:?-+:?$/.test(path || '')) continue
      if (cells.length < 5 || !path) {
        fileIssues.push('[文件总览格式] 无效文件行：' + line)
        continue
      }
      if (fileCounts.has(path)) {
        fileIssues.push('[文件总览格式] 重复文件路径：' + path)
        continue
      }
      const lines = /^(?:0|[1-9]\d*)$/.test(cells[2]) ? Number(cells[2]) : NaN
      if (!Number.isSafeInteger(lines)) fileIssues.push('[文件总览格式] 非法行数：' + path + '（' + cells[2] + '）')
      fileCounts.set(path, lines)
      fileDesc.set(path, cells[3] || '')
    }
  }
  if (!hasFileTable) fileIssues.push('[文件总览缺失] 未找到机器文件总览表')
  return { byKey, fileDesc, fileCounts, fileIssues }
}

// ---------- 人工保留段（意图速查） ----------
// 脚本只生成 文件总览 / 函数索引；「## 意图速查」整节由人工维护，生成时原样带过（否则每次生成都会被抹掉）。
const KEEP_SECTION = '## 意图速查'
function extractKeepSection(text) {
  const lines = String(text === undefined || text === null ? '' : text).split(NL)
  const out = []
  let inKeep = false
  for (const line of lines) {
    if (line.startsWith(KEEP_SECTION)) { inKeep = true; out.push(line); continue }
    if (inKeep) {
      if (line.startsWith('## ')) break
      out.push(line)
    }
  }
  while (out.length > 0 && out[out.length - 1].trim() === '') out.pop()
  return out
}
// 从人工段的表格里取「函数名」列（允许顿号/逗号/斜杠分隔的多个名字），用于存在性校验。
function extractNavRefs(sectionLines) {
  const refs = []
  for (const line of sectionLines) {
    if (!line.startsWith('|')) continue
    const cells = line.split('|').map((s) => s.trim())
    if (cells.length < 5) continue
    const names = cells[3]
    if (names === '' || names === '函数名' || names.startsWith(':')) continue
    for (const part of names.split(/[、,，/]/)) {
      const name = part.trim()
      if (name !== '') refs.push(name)
    }
  }
  return refs
}

// ---------- 渲染 ----------
// 本地时间（原用 toISOString() 取的是 UTC，表内时间会比文件 mtime 早 8 小时）
const pad2 = (v) => String(v).padStart(2, '0')
const nowDate = new Date()
const now = nowDate.getFullYear() + '-' + pad2(nowDate.getMonth() + 1) + '-' + pad2(nowDate.getDate()) + ' ' +
  pad2(nowDate.getHours()) + ':' + pad2(nowDate.getMinutes()) + ':' + pad2(nowDate.getSeconds())
function renderMd({ funcs, fileRows, keepLines }) {
  const L = []
  L.push('# 代码地图（dsh-extra-plan）')
  L.push('')
  L.push('> **维护分工**：行号区间/增删行由脚本 node pe-test/tools/代码地图生成.mjs 增量同步；**功能描述、备注、以及「意图速查」整节由 AI/人维护**（脚本刷新不会覆盖）。')
  L.push('> **用法**：先看「意图速查」按意图词找函数名 → 再到「函数索引」按函数名取行号区间 → read 该区间。')
  L.push('> 上次同步：' + now + '（脚本自动更新时间戳行）')
  L.push('')
  if (keepLines !== undefined && keepLines.length > 0) {
    for (const k of keepLines) L.push(k)
    L.push('')
  }
  L.push('## 文件总览')
  L.push('')
  L.push('| 文件 | 行数 | 说明 |')
  L.push('|:--|--:|:--|')
  for (const r of fileRows) L.push('| ' + r.path + ' | ' + r.lines + ' | ' + (r.desc || '（待补充）') + ' |')
  L.push('')
  L.push('## 函数索引')
  L.push('')
  L.push('| 文件 | 函数 | 行号 | 功能描述 | 备注 |')
  L.push('|:--|:--|:--|:--|:--|')
  for (const f of funcs) {
    const range = f.startLine === f.endLine ? 'L' + f.startLine : 'L' + f.startLine + '-' + f.endLine
    L.push('| ' + f.path + ' | ' + f.name + ' | ' + range + ' | ' + (f.desc || '（待补充）') + ' | ' + (f.note || '') + ' |')
  }
  L.push('')
  L.push('---')
  L.push('')
  L.push('*本文件由脚本增量维护；直接编辑功能描述/备注列是安全的。*')
  return L.join(NL) + NL
}

// ---------- 主流程 ----------
const oldText = existsSync(MAP_PATH) ? readFileSync(MAP_PATH, 'utf8') : ''
const old = parseOldMap(oldText)
const keepLines = extractKeepSection(oldText)
const report = [] // 结构变化 + 未接受漏检（影响 --strict、影响 [无结构变化] 判定）
const notices = [] // 每次可见的常驻提示（同名配对、已接受漏检）：不影响 --strict
let missed = 0
const funcs = []
const consumed = new Map() // key -> 已与旧行配对的次数（同名函数按出现顺序逐个配对）
const sameNameReported = new Set()
const fileRows = []
for (const { file, rel } of sourceRows) {
  const text = readFileSync(file, 'utf8')
  const lines = text.split(NL)
  const maskedLines = maskCode(text).split(NL)
  fileRows.push({ path: rel, lines: lines.length - (text.endsWith(NL) ? 1 : 0), desc: old.fileDesc.get(rel) || '' })
  const extracted = extractFunctions(lines, maskedLines)
  for (const c of unmatchedCandidates(extracted, collectDefCandidates(maskedLines))) {
    missed += 1
    report.push('[疑似漏检] ' + rel + ' ' + c.name + ' L' + c.line + ':' + c.col)
  }
  const nameCount = new Map()
  for (const e of extracted) nameCount.set(e.name, (nameCount.get(e.name) || 0) + 1)
  for (const e of extracted) {
    const key = rel + '|' + e.name
    const list = old.byKey.get(key) || []
    const idx = consumed.get(key) || 0
    consumed.set(key, idx + 1)
    const prev = list[idx]
    const rangeR = e.line === e.endLine ? 'L' + e.line : 'L' + e.line + '-' + e.endLine
    funcs.push({
      path: rel, name: e.name, startLine: e.line, endLine: e.endLine,
      desc: prev !== undefined ? prev.desc : '',
      note: prev !== undefined ? prev.note : '',
    })
    if (prev === undefined) report.push('[新增] ' + rel + ' ' + e.name + ' L' + e.line + ' 描述待补充')
    else if (prev.oldRange !== rangeR) report.push('[行号] ' + rel + ' ' + e.name + ' ' + prev.oldRange + ' -> ' + rangeR)
    // 同名告警面：只要同名条数 > 1 就一律提示（原条件在「条数相等但顺序/区间错位」时不报，等于无告警）
    if (Math.max(list.length, nameCount.get(e.name) || 0) > 1 && !sameNameReported.has(key)) {
      sameNameReported.add(key)
      notices.push('[同名] ' + rel + ' ' + e.name + ' ×' + Math.max(list.length, nameCount.get(e.name) || 0) + '（旧 ' + (list.map((r) => r.oldRange).join(' / ') || '无') + '；新 ' + (nameCount.get(e.name) || 0) + ' 条；描述按出现顺序配对，请复核）')
    }
  }
}
for (const [key, list] of old.byKey) {
  const sp = key.indexOf('|')
  const path = key.slice(0, sp)
  const name = key.slice(sp + 1)
  const usedCount = consumed.get(key) || 0
  for (let i = 0; i < list.length; i += 1) {
    if (i < usedCount) continue
    const v = list[i]
    report.push('[删除] ' + path + ' ' + name + '（旧 ' + v.oldRange + (v.desc ? '，旧描述：' + v.desc : '') + '）')
  }
}
if (CHECK) {
  for (const issue of old.fileIssues) report.push(issue)
  const currentFiles = new Set()
  for (const row of fileRows) {
    currentFiles.add(row.path)
    if (!old.fileCounts.has(row.path)) {
      report.push('[文件新增] ' + row.path + '（当前 ' + row.lines + ' 行，旧总览缺项）')
      continue
    }
    const previous = old.fileCounts.get(row.path)
    if (Number.isSafeInteger(previous) && previous !== row.lines) report.push('[文件行数] ' + row.path + ' ' + previous + ' -> ' + row.lines)
  }
  for (const path of old.fileCounts.keys()) {
    if (!currentFiles.has(path)) report.push('[文件删除] ' + path + '（旧总览有项，当前不在扫描范围）')
  }
}

// 导航校验：「意图速查」节引用的函数名必须真实存在于索引（函数改名/删除后必须同步该节，否则报 [导航失效]）
const knownNames = new Set(funcs.map((f) => f.name))
let invalidNav = 0
for (const name of new Set(extractNavRefs(keepLines))) {
  if (knownNames.has(name)) continue
  invalidNav += 1
  report.push('[导航失效] 意图速查节引用的函数不在索引里：' + name + '（函数改名/删除后请同步该节）')
}

const blocked = invalidNav > 0 || (STRICT && missed > 0)
if (CHECK) console.log('[检查模式] 不写盘（--check）：仅比对地图与代码')
else if (blocked) console.log('[阻断] 未写入地图：导航失效 ' + invalidNav + ' 条；疑似漏检 ' + missed + ' 条')
else {
  const out = renderMd({ funcs, fileRows, keepLines })
  mkdirSync(dirname(MAP_PATH), { recursive: true })
  writeFileSync(MAP_PATH, out, 'utf8')
  console.log('[OK] 已写入 ' + MAP_PATH)
}
console.log('文件 ' + sourceRows.length + ' 个；函数条目 ' + funcs.length + ' 个')
if (report.length === 0) console.log('[无结构变化]')
const details = [...report, ...notices]
const visible = FULL ? details : details.slice(0, 40)
let shortened = 0
for (const detail of visible) {
  if (!FULL && detail.length > 500) { console.log(detail.slice(0, 499) + '…'); shortened += 1 }
  else console.log(detail)
}
console.log('[详情合计] ' + details.length + ' 条；省略 ' + (details.length - visible.length) + ' 条；截短 ' + shortened + ' 条'
  + (!FULL && (visible.length < details.length || shortened > 0) ? '；可用 --full 查看完整详情' : ''))
if (CHECK) {
  if (report.length > 0) console.log('[检查模式] 地图与代码不一致或存在问题（见上）→ 退出码 1')
  else console.log('[检查模式] 地图与代码一致，文件总览、函数索引与导航无异常')
} else if (!blocked && missed > 0) console.log('[提示] 未解决的疑似漏检 ' + missed + ' 条在 --strict 下会导致退出码 1')
process.exitCode = CHECK ? Number(report.length > 0) : Number(blocked)
