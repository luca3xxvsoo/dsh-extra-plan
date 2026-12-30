// run_code 静态解析与理由函数：只接收普通参数，不持有宿主/会话运行时状态。
import { maskCodeLiteralsAndComments, sliceBalancedArgs, collectRunCodeSites, hasDynamicRunCodeAccess, readRunCodeBracketLiteral, skipRunCodeTrivia } from './run-code-scanner.js'
import { ARGS_STATE, toolExecutionOf } from './host/tool-execution.js'


// run_code 静态写模式扫描黑名单（F7'，自写正则无依赖）：防偶然写；防刻意绕过有限
// （动态 require/Function 构造/编码拼串不覆盖，见风险 R1）。白名单例外=不在黑名单：
// node:fs 只读方法族（readFileSync/readdirSync/statSync/existsSync/accessSync/readFile/
// readdir/stat/access/realpath/lstat 等）天然不命中。
export const RUNCODE_MUTATION_HINTS = [
  { id: 'fs-write', re: /\b(?:writeFileSync|appendFileSync|unlinkSync|rmSync|rmdirSync|mkdirSync|renameSync|copyFileSync|truncateSync|chmodSync|chownSync|symlinkSync|linkSync|mkdtempSync|createWriteStream|watch)\s*\(/ },
  { id: 'fs-promise-write', re: /\b(?:writeFile|appendFile|unlink|rm|rmdir|mkdir|rename|copyFile|truncate|chmod|chown|symlink|link|mkdtemp)\s*\(/ },
  { id: 'child-process-import', modules: ['child_process', 'node:child_process'] },
  { id: 'child-process-call', re: /\b(?:execSync|execFileSync|spawnSync|spawn|execFile|fork)\s*\(/ },
  { id: 'net-http-server', modules: ['net', 'node:net', 'http', 'node:http'], re: /\b(?:createServer|listen)\s*\(/ },
  { id: 'eval-function', re: /\b(?:eval|Function)\s*\(/ },
  { id: 'process-binding', re: /\bprocess\s*\.\s*binding\s*\(/ },
  { id: 'dlopen', re: /\bprocess\s*\.\s*dlopen\s*\(/ },
  { id: 'node-vm', modules: ['node:vm'], re: /\b(?:runInThisContext|runInNewContext|runInContext|compileFunction)\s*\(/ },
]

// run_code 的 code 文本提取（DTO 口径：只认对象态 arguments 的 code 字符串）。
// 口径：字符串态不解析、不把原文当 code；非字符串 code 与缺失一律返回 ''，不抛错。
export function runCodeTextOf(exec) {
  const dto = toolExecutionOf(exec)
  if (dto.argsState !== ARGS_STATE.VALUE) return ''
  const value = dto.argsValue
  const code = value !== null && typeof value === 'object' ? value.code : undefined
  return typeof code === 'string' ? code : ''
}

// 仅识别已有的字面量 require 和带 from 的静态模块声明，不展开表达式。
const MODULE_BINDING = '[$_\\p{ID_Start}][$_\\u200c\\u200d\\p{ID_Continue}]*'
const MODULE_NAMED_BINDINGS = '\\{[^{};]*\\}'
const MODULE_NAMESPACE_BINDING = '\\*\\s*as\\s+' + MODULE_BINDING
const IMPORT_BINDINGS = MODULE_BINDING + '(?:\\s*,\\s*(?:' + MODULE_NAMESPACE_BINDING + '|' + MODULE_NAMED_BINDINGS + '))?'
const MODULE_FROM_HEAD = new RegExp(
  '(?<![$.\\p{ID_Continue}])(?:import(?![$\\p{ID_Continue}])\\s*(?:' + IMPORT_BINDINGS + '|' + MODULE_NAMESPACE_BINDING + '|' + MODULE_NAMED_BINDINGS + ')'
  + '|export(?![$\\p{ID_Continue}])\\s*(?:\\*(?:\\s*as\\s+' + MODULE_BINDING + ')?|' + MODULE_NAMED_BINDINGS + '))\\s*(?<![$\\p{ID_Continue}])from(?![$\\p{ID_Continue}])',
  'gu',
)

function collectStaticRiskModules(text, masked) {
  const modules = new Set()
  // 只回读已由 masked 定位的字面量位置，绝不把整段原文重新送进风险正则。
  const literal = /(['"])([a-z_:]+)\1/y
  const readModule = (start, requireClose) => {
    literal.lastIndex = skipRunCodeTrivia(text, start)
    const match = literal.exec(text)
    if (match !== null && (!requireClose || masked[skipRunCodeTrivia(text, literal.lastIndex)] === ')')) modules.add(match[2])
  }
  for (const match of masked.matchAll(/(?<![$\p{ID_Continue}])require\s*\(/gu)) {
    let before = match.index - 1
    while (before >= 0 && /\s/.test(masked[before])) before -= 1
    if (masked[before] !== '.') readModule(match.index + match[0].length, true)
  }
  for (const match of masked.matchAll(MODULE_FROM_HEAD)) readModule(match.index + match[0].length, false)
  return modules
}

function collectMutationHints(text, masked) {
  const modules = collectStaticRiskModules(text, masked)
  return RUNCODE_MUTATION_HINTS.filter((hint) => hint.re?.test(masked) || hint.modules?.some((name) => modules.has(name))).map((hint) => hint.id)
}

// 静态扫描 code 返回命中的 hint id 列表（去重、按 RUNCODE_MUTATION_HINTS 顺序）。
export function codeMutationHints(code) {
  const text = typeof code === 'string' ? code : ''
  return text === '' ? [] : collectMutationHints(text, maskCodeLiteralsAndComments(text))
}

// 安全的静态参数字面量子集：一次解析与校验，拒绝重复键和污染键。
// 失败时由调用方保留原 argsText 走运行时瀑布。
export function parseStaticLiteral(input) {
  const source = typeof input === 'string' ? input.trim() : ''
  if (source === '') return { ok: false, value: undefined }

  let index = 0
  const fail = () => { throw new Error('not a static literal') }
  const skipWhitespace = () => {
    while (index < source.length && /\s/.test(source[index])) index += 1
  }
  const isIdentifierChar = (ch) => ch !== undefined && /[A-Za-z0-9_$]/.test(ch)

  const parseString = () => {
    const quote = source[index]
    if (quote !== "'" && quote !== '"') fail()
    index += 1
    let value = ''
    while (index < source.length) {
      const ch = source[index]
      index += 1
      if (ch === quote) return value
      if (ch === '\n' || ch === '\r') fail()
      if (ch !== '\\') {
        value += ch
        continue
      }
      if (index >= source.length) fail()
      const escaped = source[index]
      index += 1
      if (escaped === 'n') value += '\n'
      else if (escaped === 'r') value += '\r'
      else if (escaped === 't') value += '\t'
      else if (escaped === 'b') value += '\b'
      else if (escaped === 'f') value += '\f'
      else if (escaped === 'v') value += '\v'
      else if (escaped === '0') {
        if (/[0-9]/.test(source[index] || '')) fail()
        value += '\0'
      } else if (escaped === 'u') {
        const hex = source.slice(index, index + 4)
        if (!/^[0-9A-Fa-f]{4}$/.test(hex)) fail()
        value += String.fromCharCode(Number.parseInt(hex, 16))
        index += 4
      } else if (escaped === 'x') {
        const hex = source.slice(index, index + 2)
        if (!/^[0-9A-Fa-f]{2}$/.test(hex)) fail()
        value += String.fromCharCode(Number.parseInt(hex, 16))
        index += 2
      } else if (escaped === '\\' || escaped === '/' || escaped === "'" || escaped === '"') value += escaped
      else fail()
    }
    fail()
  }

  const parseValue = () => {
    skipWhitespace()
    const ch = source[index]
    if (ch === "'" || ch === '"') return parseString()
    if (ch === '{') {
      index += 1
      const value = {}
      const keys = new Set()
      skipWhitespace()
      if (source[index] === '}') { index += 1; return value }
      while (true) {
        skipWhitespace()
        let key
        if (source[index] === "'" || source[index] === '"') key = parseString()
        else {
          const match = /^[A-Za-z_$][A-Za-z0-9_$]*/.exec(source.slice(index))
          if (match === null) fail()
          key = match[0]
          index += key.length
        }
        if (key === '__proto__' || key === 'constructor' || key === 'prototype' || keys.has(key)) fail()
        keys.add(key)
        skipWhitespace()
        if (source[index] !== ':') fail()
        index += 1
        value[key] = parseValue()
        skipWhitespace()
        if (source[index] === '}') { index += 1; return value }
        if (source[index] !== ',') fail()
        index += 1
        skipWhitespace()
        if (source[index] === '}') { index += 1; return value }
      }
    }
    if (ch === '[') {
      index += 1
      const value = []
      skipWhitespace()
      if (source[index] === ']') { index += 1; return value }
      while (true) {
        value.push(parseValue())
        skipWhitespace()
        if (source[index] === ']') { index += 1; return value }
        if (source[index] !== ',') fail()
        index += 1
        skipWhitespace()
        if (source[index] === ']') { index += 1; return value }
      }
    }
    for (const [word, value] of [['true', true], ['false', false], ['null', null]]) {
      if (source.startsWith(word, index) && !isIdentifierChar(source[index + word.length])) {
        index += word.length
        return value
      }
    }
    const number = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(source.slice(index))
    if (number !== null) {
      const value = Number(number[0])
      if (!Number.isFinite(value)) fail()
      index += number[0].length
      return value
    }
    fail()
  }

  try {
    const parsed = parseValue()
    skipWhitespace()
    if (index !== source.length) fail()
    return { ok: true, value: parsed }
  } catch (error) {
    return { ok: false, value: undefined }
  }
}

export function createRunCodeStatic() {
  // run_code 拆解、组判定与聚合共用单一纯函数实现；直呼与组成员路径不复制规则，
  // 闭包依赖显式传入，分支顺序与 listener 合同保持一致。
  
  // 拆解 run_code 的 code 文本为工具组（静态预审用）。返回 { members, dynamic }：
  // members = 去重后的组员数组（按出现顺序；裸写伪成员固定排末尾）；
  // dynamic = 是否出现静态不可解析的动态工具访问（tools[var] 等）——不计入组，运行时瀑布兜底。
  // 组员形状：
  //   { kind:'tool', name, argsParsed:boolean, args:object|null, argsText:string }（参数不可解析时 argsParsed:false）
  //   { kind:'bare-write', name:'write', hints:string[] }（裸写伪工具）
  // 只记录当前源码的工具成员，不展开内层 run_code；静态识别的保留名由组预审拒绝。
  // 动态工具访问由实际 tools/pre-execute 检查；参数不可解析的静态成员仍保留原文。
  function decomposeRunCode(code) {
    const text = typeof code === 'string' ? code : ''
    const members = []
    if (text === '') return { members, dynamic: false }
    const masked = maskCodeLiteralsAndComments(text)
    const namedCallHeadMask = new Array(text.length).fill(false)
    const seen = new Set()
    const addMember = (member) => {
      // 去重键 = name + '\u0001' + (argsParsed ? JSON.stringify(args) : '#raw:' + argsText)。
      // 同名同参重复调用判定恒同，合并去重；同名不同参分别保留。
      const key = member.kind === 'bare-write'
        ? 'bare-write\u0001' + member.hints.join('\u0001')
        : member.name + '\u0001' + (member.argsParsed ? JSON.stringify(member.args) : '#raw:' + member.argsText)
      if (seen.has(key)) return
      seen.add(key)
      members.push(member)
    }
    const markRange = (start, end) => {
      for (let k = start; k <= end && k < namedCallHeadMask.length; k += 1) namedCallHeadMask[k] = true
    }
    // 调用点唯一由共享扫描器提取；动态 tools[...] 访问不生成静态成员。
    const sites = collectRunCodeSites(text, masked)
    const dynamic = hasDynamicRunCodeAccess(text, masked)
    for (const site of sites) {
      if (site.name === undefined) continue
      const argsText = site.innerText
      const parsed = parseStaticLiteral(argsText)
      const argsParsed = parsed.ok
      const args = argsParsed ? parsed.value : null
      addMember({ kind: 'tool', name: site.name, argsParsed, args, argsText })
      markRange(site.start, site.calleeEnd)
    }
    // 只遮蔽有静态名字的调用头 [site.start, site.calleeEnd]，含左括号，不含参数正文；模块名仍从原文的已确认字面量回读。
    const hintScanChars = masked.split('')
    for (let k = 0; k < namedCallHeadMask.length; k += 1) { if (namedCallHeadMask[k]) hintScanChars[k] = ' ' }
    const hints = collectMutationHints(text, hintScanChars.join(''))
    if (hints.length > 0) addMember({ kind: 'bare-write', name: 'write', hints })
    return { members, dynamic }
  }
  
  // 多调用容错闸门：tools.* 调用点（未去重、含多行与动态访问；裸写不计）≥2 时，
  // 每点必须有独立 try/catch（try 内恰 1 点、块后紧跟 catch）；allSettled/.catch/包装函数不算。
  // 单调用豁免；只扫描当前脚本文本，不展开任何工具参数中的子源码。
  function runCodeCatchGateReason(code) {
    const text = typeof code === 'string' ? code : ''
    if (text === '') return null
    const msk = maskCodeLiteralsAndComments(text)
    const sites = collectRunCodeSites(text, msk)
    const total = sites.length
    if (total < 2) return null
    const tlen = text.length
    const protectedIdx = new Set()
    const within = (site, a, b) => site.start >= a && site.start <= b
    // ① try/catch 保护：masked 上扫 try（前后非 idChar）→ 跳过 ws 须 '{' → 配平取块区间；
    //    块后跳过 ws 须 catch（catch 后一字符非 idChar，兼容 catch(e)/catch{}）；
    //    该 try 块内恰 1 个调用点 → 该点计入保护；≥2 个 → 均不保护。
    let ti = 0
    while (ti < tlen) {
      const tIdx = msk.indexOf('try', ti)
      if (tIdx === -1) break
      if ((tIdx === 0 || (msk[tIdx - 1] === undefined || !/[A-Za-z0-9_$]/.test(msk[tIdx - 1]))) && (tIdx + 3 >= tlen || (msk[tIdx + 3] === undefined || !/[A-Za-z0-9_$]/.test(msk[tIdx + 3])))) {
        let k = tIdx + 3
        while (k < tlen && /\s/.test(msk[k])) k += 1
        if (msk[k] === '{') {
          // 花括号专用配平（'{' 开头、'}' 归零即断；不用 sliceBalancedArgs——它在 ')' 归零才断，
          // 会把 try 块区间错误延伸到 catch 的 '(e)'）
          let depthB = 0
          let braceClose = -1
          for (let x = k; x < tlen; x += 1) {
            if (msk[x] === '{') depthB += 1
            else if (msk[x] === '}') { depthB -= 1; if (depthB === 0) { braceClose = x; break } }
          }
          if (braceClose !== -1) {
            let c = braceClose + 1
            while (c < tlen && /\s/.test(msk[c])) c += 1
            if (msk.slice(c, c + 5) === 'catch' && (c + 5 >= tlen || (msk[c + 5] === undefined || !/[A-Za-z0-9_$]/.test(msk[c + 5])))) {
              const hits = []
              for (let s = 0; s < sites.length; s += 1) {
                if (within(sites[s], k, braceClose)) hits.push(s)
              }
              if (hits.length === 1) protectedIdx.add(hits[0])
            }
            ti = braceClose + 1
            continue
          }
        }
      }
      ti = tIdx + 3
    }
    if (protectedIdx.size === total) return null
    return 'run_code 内 ' + total + ' 个工具调用未全部独立容错：请给每个调用点各写一个独立 try/catch——一次只包 1 个调用、块后紧跟 catch。已保护 ' + protectedIdx.size + ' 个。写法示例：try { inspect(await tools.read({ file_path: "x" })) } catch (e) { inspect(String(e)) }'
  }
  
  // planner 静态调用点计数：只算当前脚本文本的工具站点，一处计一次。
  function runCodeSiteCount(code) {
    const text = typeof code === 'string' ? code : ''
    if (text === '') return 0
    const masked = maskCodeLiteralsAndComments(text)
    return collectRunCodeSites(text, masked).length
  }
  
  // 子调用语义判定：DTO 的两个来源分别独立判定，不得合并为 isSubCall——
  // hasSubFlag 严格对应宿主的 sub 标记（===true，不折叠真值；组判定合成成员）；
  // parentRef 对应宿主的 parent 原始引用（不判真值、不转字符串；运行时嵌套判定，与官方
  // dsh-tools nested 判定同口径）。两者任一成立 → true，其余 false（直呼/根 run_code 不算子调用）。
  function isRunCodeSubCall(exec) {
    const dto = toolExecutionOf(exec)
    if (dto.hasSubFlag === true) return true
    if (dto.parentRef !== undefined) return true
    return false
  }
  
  // 单实例子调用超限文案（供运行时计数器与测试共用）。
  function runCodeDispatchCapText(rid, count, cap) {
    return `run_code 实例（rootCallId ${rid}）子调用数 ${count} 超过上限 ${cap}（exploreBudget）：请拆分 run_code 或提高 exploreBudget；循环/动态放大同样受限`
  }
  
  return {
    maskCodeLiteralsAndComments,
    sliceBalancedArgs,
    decomposeRunCode,
    runCodeCatchGateReason,
    collectRunCodeSites,
    runCodeSiteCount,
    isRunCodeSubCall,
    runCodeDispatchCapText,
  }
}
