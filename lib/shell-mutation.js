// dsh-extra-plan shell mutation 辅助函数。
// 纯命令解码与跨平台写入形态匹配；不持有 host 或 apply 状态。
// 命令文本一律经 toolExecutionOf(exec) 产出的 DTO（argsText/argsValue）取用，不直读宿主执行对象的 arguments 字段。
import { ARGS_STATE, toolExecutionOf } from './host/tool-execution.js'

// PWSH 写动词判定（P2 位置判定）：语法级写形态全文本匹配（git 写子命令/.NET 静态/COM FSO/
// Export-Csv/Export-Clixml/Tee-Object/Start-Transcript；1-6 流号与 *>/*>> 重定向，保留
// 2>&1/1>&2/*>&1 等 stream→stream 合并例外）；裸写动词按命令位判定——段首、块关键字之后、
// 块体左花括号之后、PowerShell 赋值右值（$var =、[type]$var =、粘连 $var=）、return 之后
// 与 $()/@(/( 子表达式入口均为命令位，参数位整词一律放行；裸 > / >> 由 redirectEvidence
// 按引号/左邻 =- 复合序列（=>、->）与右邻 & 流合并目标判定（圆括号深度不参与，子表达式内重定向仍判写；PowerShell 中裸 > 与 >= 一律判写、比较须用 -gt/-ge，右邻纯数字如 $i > 4 同样判写）。
export const PWSH_MUTATION = /\bgit\s+(add|commit|checkout|switch|restore|clean|rm|mv|reset)\b|\b(Export-Csv|Export-Clixml|Tee-Object|Start-Transcript)\b|\[System\.IO\.File\]::(WriteAllText|WriteAllBytes|AppendAllText|Delete|Move|Copy|Replace|Encrypt|Decrypt)|\[IO\.File\]::(WriteAllText|WriteAllBytes|AppendAllText|Delete|Move|Copy|Replace|Encrypt|Decrypt)|\[System\.IO\.(FileStream|StreamWriter|BinaryWriter)\]::new|\[System\.IO\.Compression\.ZipFile\]::(CreateFromDirectory|ExtractToDirectory)|\[System\.IO\.Directory\]::(Delete|Move|CreateDirectory)|New-Object\s+-ComObject\s+Scripting\.FileSystemObject|(?:[1-6]|\*)>>?(?!&(?:[1-6]|\*))/i
export const PWSH_BARE_WORDS = /\b(New-Item|Remove-Item|Rename-Item|Move-Item|Copy-Item|Set-Content|Add-Content|Clear-Content|Out-File|Set-Item|New-ItemProperty|Set-ItemProperty|Remove-ItemProperty|mkdir|rmdir|rd|del|erase|copy|move|ren|rename|xcopy|robocopy)\b/i

// bash 写命令（与 PWSH_MUTATION 严格对等，识别创建/修改/删除文件的操作；P2 起为位置判定）：
//   - 裸命令词：rm/mv/cp/mkdir/rmdir/touch/tee/chmod/chown/ln/install/rsync/truncate/
//     fallocate/shred/zip 按命令位判定——按 ; 换行 && || | & 切段后每段跑命令位状态机：
//     段首、块关键字（try/if/for/while/else 等）之后、块体左花括号之后、块体右花括号
//     收尾后（衔接 catch/finally/else/elseif/while 续块）均为命令位，
//     参数位整词一律放行（如 grep -rn rm src/、echo "del done"、echo if then rm、
//     参数位的花括号 echo { rm } 放行）；
//     段首为 sudo/env/nohup/command 时跳过包装词与选项，其后的命令词仍按命令位判定。
//   - 已知边界（与 PWSH_MUTATION 对等）：语法级写形态出现在参数位置仍全文本命中；命令位判定下
//     包管理器命令首词非写动词不拦；首词即 install/rsync/truncate/fallocate/shred/zip 仍拦。
//   - 已知边界（新增①）：块内嵌套 shell（如 bash -c '…'、pwsh -Command '…'）的递归判定受
//     depth 上限约束（depth >= 4 直接返回 false），超深嵌套中的写形态可能漏拦。
//   - 当前行为：splitShellSegments不以引号内静态分隔符切段，echo "x; then rm"不形成rm命令；
//     可执行$()与bash -c内层仍递归判定，不承诺完整shell语法或“带引号都只读”。
//   - git 写子命令：add/commit/checkout/switch/restore/clean/rm/mv/reset
//   - sed 原地修改：sed -i / sed -i.bak / sed --in-place（sed\s+(?:--in-place\b|(?:-[A-Za-z]*\s+)*-i\b)：
//     覆盖 -i 前带其他短选项（如 sed -n -i），且不误拦 sed 脚本内容里的 -i 字符串
//     （如 sed 's/-i/x/' file 只读输出）；残余边界（极罕见）：-e 带脚本参数后再 -i
//     的复合写法会漏拦，PWSH 无对等物，按严格对等不扩大）
//   - 重定向写：> >> 2> 2>> &> >&（fd→fd 重定向属只读管道不拦截：2>&1/1>&2 由
//     [0-9]?>>? 后负向前瞻排除 &N；>&2 由 >& 后负向前瞻排除数字）

export const BASH_MUTATION = /git\s+(add|commit|checkout|switch|restore|clean|rm|mv|reset)\b|sed\s+(?:--in-place\b|(?:-[A-Za-z]*\s+)*-i\b)|(?:[0-9]?>>?(?!&\d)|&>|>&(?!\d))|\bdd\b[^|]*\sof=|wget\s+.*-O\b|curl\s+.*-o\b|\bvi(m)?\s+\S|\bnano\s+\S|tar\s+-[A-Za-z]*c/i
export const BASH_BARE_WORDS = /\b(rm|mv|cp|mkdir|rmdir|touch|tee|chmod|chown|ln|install|rsync|truncate|fallocate|shred|zip)\b/i

export function commandTextOf(exec) {
  const dto = toolExecutionOf(exec)
  // 取值优先级：对象态（含字符串态 JSON.parse 出的对象）只认 command 字符串字段；
  // 字符串态回落 argsText 原文（空串回空串、非法 JSON 也原样使用）；缺失/其它形态回空串。
  const value = dto.argsValue
  if (value !== null && typeof value === 'object' && typeof value.command === 'string') return value.command
  return dto.argsState === ARGS_STATE.TEXT ? dto.argsText : ''
}

export function pwshCommandOf(exec) { return commandTextOf(exec) }
export function bashCommandOf(exec) { return commandTextOf(exec) }

const SHELL_PREFIX_WORDS = new Set(['sudo', 'env', 'nohup', 'command'])
const INNER_SHELL_WORDS = new Set(['pwsh', 'powershell', 'cmd', 'bash', 'sh'])
// 内层 shell 名统一取 basename 并去掉可选 .exe（两处判定共用同一规范化规则）。
const INNER_SHELL_BASENAME = /^.*[\\/]|\.exe$/g

function shellWords(segment, isPowerShell) {
  const words = []
  const backtick = String.fromCharCode(96)
  let index = 0
  while (index < segment.length) {
    while (index < segment.length && /\s/.test(segment[index])) index += 1
    if (index >= segment.length) break
    const start = index
    let value = ''
    let quoted = false
    let quote = ''
    while (index < segment.length) {
      const ch = segment[index]
      if (quote !== '') {
        if (quote === "'") {
          // PowerShell 单引号内仅连续两个单引号表示字面引号；Bash 单引号内全部字面。
          if (isPowerShell && ch === "'" && segment[index + 1] === "'") { value += "'"; index += 2; continue }
          if (ch === "'") { quote = ''; index += 1; continue }
          value += ch
          index += 1
          continue
        }
        // 双引号：PowerShell 用反引号转义，Bash 用反斜杠转义。
        if (isPowerShell) {
          if (ch === backtick && index + 1 < segment.length) { value += segment[index + 1]; index += 2; continue }
        } else if (ch === '\\' && index + 1 < segment.length) {
          value += segment[index + 1]
          index += 2
          continue
        }
        if (ch === '"') { quote = ''; index += 1; continue }
        value += ch
        index += 1
        continue
      }
      if (/\s/.test(ch)) break
      if (ch === "'" || ch === '"') { quote = ch; quoted = true; index += 1; continue }
      if (isPowerShell ? ch === backtick : ch === '\\') {
        if (index + 1 < segment.length) { value += segment[index + 1]; index += 2; continue }
      }
      value += ch
      index += 1
    }
    words.push({ value, quoted, raw: segment.slice(start, index) })
  }
  return words
}

const PWSH_DOWNLOAD_COMMANDS = new Set(['invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm'])
// OutF is the shortest unambiguous prefix; a quoted value after ':' is still a parameter.
const PWSH_DOWNLOAD_OUTPUT = /^-outf(?:i(?:l(?:e)?)?)?(?::|$)/i

function pwshCommandSegmentsText(text) {
  let quote = ''
  const parts = []
  let start = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch === '\u0060' && quote !== "'") {
      const newlineLength = text.startsWith('\r\n', i + 1) ? 2 : /[\r\n]/.test(text[i + 1] ?? '') ? 1 : 0
      if (newlineLength !== 0) {
        parts.push(text.slice(start, i))
        start = i + 1 + newlineLength
        i = start - 1
      } else i += 1
      continue
    }
    if (quote !== '') { if (ch === quote) quote = ''; continue }
    if (ch === "'" || ch === '"') { quote = ch; continue }
    // A hash inside a bare argument (such as a URL fragment) is not a line comment.
    const lineComment = ch === '#' && (i === 0 || /[\s;|&(){}]/.test(text[i - 1]))
    const blockComment = ch === '<' && text[i + 1] === '#'
    if (!lineComment && !blockComment) continue
    parts.push(text.slice(start, i), ' ')
    if (blockComment) {
      const end = text.indexOf('#>', i + 2)
      i = end < 0 ? text.length : end + 1
    } else {
      while (i + 1 < text.length && !/[\r\n]/.test(text[i + 1])) i += 1
    }
    start = i + 1
  }
  parts.push(text.slice(start))
  return parts.join('')
}

// Bash 的行注释必须在词首；引号、续行和经过转义的参数边界不算注释起点。
function bashCommandSegmentsText(text) {
  let quote = ''
  let wordStart = true
  const parts = []
  let start = 0
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch.charCodeAt(0) === 92 && quote !== "'" && i + 1 < text.length) {
      if (!/[\r\n]/.test(text[i + 1])) wordStart = false
      i += text.startsWith('\r\n', i + 1) ? 2 : 1
      continue
    }
    if (quote !== '') { if (ch === quote) quote = ''; continue }
    if (ch === "'" || ch === '"' || ch === '\u0060') { quote = ch; wordStart = false; continue }
    if (ch === '#' && wordStart) {
      parts.push(text.slice(start, i))
      while (i + 1 < text.length && !/[\r\n]/.test(text[i + 1])) i += 1
      start = i + 1
      continue
    }
    wordStart = /[\s;|&()<>]/.test(ch)
  }
  parts.push(text.slice(start))
  return parts.join('')
}

function hasPwshDownloadOutput(words, start) {
  let depth = 0
  for (let i = start; i < words.length; i += 1) {
    const raw = words[i].raw
    if (depth === 0 && PWSH_DOWNLOAD_OUTPUT.test(raw)) return true
    // Parameters inside a parenthesized expression or script block belong to that expression.
    for (const ch of shellSyntaxText(raw, true)) {
      if (ch === '(' || ch === '{') depth += 1
      else if (ch === ')' || ch === '}') {
        if (depth === 0) return false
        depth -= 1
      }
    }
  }
  return false
}

function splitShellSegments(text, isPowerShell) {
  const segments = []
  const backtick = String.fromCharCode(96)
  let start = 0
  let quote = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote !== '') {
      if (quote === "'") {
        if (isPowerShell && ch === "'" && text[i + 1] === "'") { i += 1; continue }
        if (ch === "'") quote = ''
        continue
      }
      if (isPowerShell) {
        if (ch === backtick && i + 1 < text.length) { i += 1; continue }
      } else if (ch === '\\' && i + 1 < text.length) { i += 1; continue }
      if (ch === '"') quote = ''
      continue
    }
    if (ch === "'" || ch === '"') { quote = ch; continue }
    if (isPowerShell ? ch === backtick : ch === '\\') {
      if (i + 1 < text.length) i += 1
      continue
    }
    // [fd]>&[fd]（如 2>&1）是流合并重定向词元，其 & 不作为命令分隔符。
    if (ch === '&' && text[i - 1] === '>' && /[0-9*]/.test(text[i + 1] ?? '')) continue
    if (ch === ';' || ch === '\n' || ch === '\r') {
      segments.push(text.slice(start, i))
      start = i + 1
      continue
    }
    if (ch === '&' || ch === '|') {
      segments.push(text.slice(start, i))
      if (text[i + 1] === ch) i += 1
      start = i + 1
    }
  }
  segments.push(text.slice(start))
  return segments
}

function shellParenEnd(text, open, isPowerShell) {
  const backtick = String.fromCharCode(96)
  let depth = 0
  let quote = ''
  for (let i = open; i < text.length; i += 1) {
    const ch = text[i]
    if (quote !== '') {
      if (quote === "'") {
        if (isPowerShell && ch === "'" && text[i + 1] === "'") { i += 1; continue }
        if (ch === "'") quote = ''
        continue
      }
      if (quote === '"' && isPowerShell) {
        if (ch === backtick && i + 1 < text.length) { i += 1; continue }
        if (ch === '"') quote = ''
        continue
      }
      if (quote === '"' || quote === backtick) {
        if (ch === '\\' && i + 1 < text.length) { i += 1; continue }
        if (ch === quote) quote = ''
        continue
      }
    }
    if (ch === "'" || ch === '"') { quote = ch; continue }
    if (!isPowerShell && ch === backtick) { quote = backtick; continue }
    if (isPowerShell ? ch === backtick : ch === '\\') {
      if (i + 1 < text.length) i += 1
      continue
    }
    if (ch === '(') depth += 1
    else if (ch === ')') {
      depth -= 1
      if (depth === 0) return i
    }
  }
  return text.length
}

function executableShellSubexpressions(text, isPowerShell) {
  const inners = []
  const backtick = String.fromCharCode(96)
  let quote = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote === "'") {
      if (isPowerShell && ch === "'" && text[i + 1] === "'") { i += 1; continue }
      if (ch === "'") quote = ''
      continue
    }
    if (quote === '"') {
      if (isPowerShell) {
        if (ch === backtick && i + 1 < text.length) { i += 1; continue }
      } else if (ch === '\\' && i + 1 < text.length) { i += 1; continue }
      if (ch === '"') { quote = ''; continue }
    } else if (quote === '') {
      if (ch === "'" || ch === '"') { quote = ch; continue }
      if (isPowerShell ? ch === backtick : ch === '\\') {
        if (i + 1 < text.length) { i += 1; continue }
      }
    }
    if (!isPowerShell && ch === backtick) {
      let j = i + 1
      let inner = ''
      while (j < text.length) {
        if (text[j] === '\\' && j + 1 < text.length) { inner += text[j] + text[j + 1]; j += 2; continue }
        if (text[j] === backtick) break
        inner += text[j]
        j += 1
      }
      if (j < text.length) { inners.push(inner); i = j; continue }
    }
    if (ch !== '$' && !(isPowerShell && ch === '@')) continue
    let open = i + 1
    while (open < text.length && /\s/.test(text[open])) open += 1
    if (text[open] !== '(') continue
    const close = shellParenEnd(text, open, isPowerShell)
    if (close > open && close <= text.length) inners.push(text.slice(open + 1, close < text.length ? close : text.length))
    if (close < text.length) i = close
  }
  return inners
}

function shellSyntaxText(text, isPowerShell) {
  const chars = text.split('')
  const backtick = String.fromCharCode(96)
  let quote = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote !== '') {
      chars[i] = ' '
      if (quote === "'") {
        if (isPowerShell && ch === "'" && text[i + 1] === "'") { chars[i + 1] = ' '; i += 1; continue }
        if (ch === "'") quote = ''
        continue
      }
      if (isPowerShell ? ch === backtick : ch === '\\') {
        if (i + 1 < text.length) { chars[i + 1] = ' '; i += 1; continue }
      }
      if (ch === '"') quote = ''
      continue
    }
    if (ch === "'" || ch === '"') { quote = ch; chars[i] = ' '; continue }
    if (isPowerShell ? ch === backtick : ch === '\\') {
      if (i + 1 < text.length) { chars[i] = ' '; chars[i + 1] = ' '; i += 1 }
    }
  }
  return chars.join('')
}

const WRAPPER_OPTION_WITH_VALUE = new Set(['-u', '-g', '-h', '-C', '-p', '--user', '--group', '--chdir', '--host', '--unset', '--prompt'])

function isInnerShellWord(word) {
  return INNER_SHELL_WORDS.has(word.toLowerCase().replace(INNER_SHELL_BASENAME, ''))
}
function innerShellScript(words, index) {
  const command = words[index].value.toLowerCase().replace(INNER_SHELL_BASENAME, '')
  const bash = command === 'bash' || command === 'sh'
  const cmd = command === 'cmd'
  const flags = cmd ? /^\/[ck]$/i : bash ? /^-[ilrsxv]*c[ilrsxv]*$/ : /^(?:-Command|-c)$/i
  let flagAt = index + 1
  while (flagAt < words.length && !words[flagAt].quoted && !flags.test(words[flagAt].value)) {
    const option = words[flagAt].value
    if (cmd ? !/^\/(?:d|s|q|a|u|e:(?:on|off)|f:(?:on|off)|v:(?:on|off))$/i.test(option)
      : bash ? !/^(?:-[ilrsxv]+|--(?:login|noprofile|norc))$/.test(option)
      : !/^(?:-noprofile|-nologo|-noninteractive|-nop|-nol|-noni)$/i.test(option)) return null
    flagAt += 1
  }
  const token = words[flagAt + 1]
  if (words[flagAt]?.quoted || !flags.test(words[flagAt]?.value ?? '') || token === undefined) return null
  if (bash) return { text: token.value, bash, cmd }
  if (token.quoted) {
    if (flagAt + 2 !== words.length || !/^(?:'.*'|".*")$/s.test(token.raw)) return null
    return { text: token.raw.slice(1, -1), bash, cmd }
  }
  return { text: words.slice(flagAt + 1).map((item) => item.raw).join(' '), bash, cmd }
}

function isEnvAssignment(word) {
  return /^[A-Za-z_][A-Za-z0-9_]*=/.test(word)
}

  const PS_ASSIGN_LHS = /^\$[\w:]+$|^\[[\w.]+\]\$?\w+$/
  const PS_ASSIGN_GLUED = /^(?:\$[\w:]+|\[[\w.]+\]\$?\w+)\s*=(.*)$/
  const PS_BLOCK_HEAD_GLUED = /^(?:try|catch|finally|if|elseif|else|foreach|for|while|do|switch)\s*\(/i
  const PS_SUBEXPR = /^(\$\s*\(|@\s*\(|\()(.*)$/
  // redirectEvidence：引号外、左邻紧邻 = 或 - 组成 =>/-> 时豁免、右邻紧邻 & 流合并目标时豁免，其余裸 > / >> 判写；PowerShell 中裸 > / >> 无条件为重定向运算符、>= 序列词法上即为重定向（比较须用 -gt/-ge），右邻纯数字如 $i > 4、$i > 0 同样判写；
  // 圆括号深度不参与判定——$(Get-Date > f.txt) 等子表达式内重定向仍判写。
  function redirectEvidence(text, syntaxText) {
    for (let i = 0; i < text.length; i += 1) {
      if (syntaxText[i] !== '>') continue
      if (i > 0 && (text[i - 1] === '=' || text[i - 1] === '-')) continue
      const j = i + (text[i + 1] === '>' ? 1 : 0)
      if (text[j + 1] === '&') continue
      return { rule: 'PWSH_MUTATION', value: '' }
    }
    return null
  }

// 块头关键字按 shell 语法比较：PowerShell 不区分大小写，bash 保留区分大小写；其后应跟块体左花括号。
const SHELL_BLOCK_HEAD_WORDS = new Set(['try', 'catch', 'finally', 'if', 'elseif', 'else', 'foreach', 'for', 'while', 'do', 'switch'])
// 段首块关键字（整词等值比较）：以段首形式出现、其后不跟花括号，其后仍是命令位。
const SHELL_BLOCK_SEGMENT_WORDS = new Set(['then', 'do', 'else', 'elif', 'fi', 'done', 'esac', 'in'])

function syntaxRuleOf(syntaxRe) {
  if (syntaxRe === PWSH_MUTATION) return 'PWSH_MUTATION'
  if (syntaxRe === BASH_MUTATION) return 'BASH_MUTATION'
  return null
}

function bareRuleOf(bareRe) {
  if (bareRe === PWSH_BARE_WORDS) return 'PWSH_BARE_WORDS'
  if (bareRe === BASH_BARE_WORDS) return 'BASH_BARE_WORDS'
  return null
}

export function mutationTextEvidence(text, syntaxRe, bareRe, depth) {
  if (text === '' || depth >= 4) return null
  const isPowerShell = syntaxRe === PWSH_MUTATION || bareRe === PWSH_BARE_WORDS
  const segmentsText = isPowerShell ? pwshCommandSegmentsText(text) : bashCommandSegmentsText(text)
  const syntaxText = shellSyntaxText(segmentsText, isPowerShell)
  if (syntaxRe.test(syntaxText)) {
    const rule = syntaxRuleOf(syntaxRe)
    return rule === null ? null : { rule, value: '' }
  }
  if (isPowerShell) {
    const redirect = redirectEvidence(segmentsText, syntaxText)
    if (redirect !== null) return redirect
  }
  const nestedEvidenceOf = (inner) => {
    const nestedEvidence = mutationTextEvidence(inner, syntaxRe, bareRe, depth + 1)
    if (nestedEvidence !== null) return nestedEvidence
    if (syntaxRe !== PWSH_MUTATION || bareRe !== PWSH_BARE_WORDS) {
      const pwshEvidence = mutationTextEvidence(inner, PWSH_MUTATION, PWSH_BARE_WORDS, depth + 1)
      if (pwshEvidence !== null) return pwshEvidence
    }
    if (syntaxRe !== BASH_MUTATION || bareRe !== BASH_BARE_WORDS) {
      const bashEvidence = mutationTextEvidence(inner, BASH_MUTATION, BASH_BARE_WORDS, depth + 1)
      if (bashEvidence !== null) return bashEvidence
    }
    return null
  }
  for (const inner of executableShellSubexpressions(segmentsText, isPowerShell)) {
    const nestedEvidence = nestedEvidenceOf(inner)
    if (nestedEvidence !== null) return nestedEvidence
  }
  const segs = splitShellSegments(segmentsText, isPowerShell)
  let blockPending = false
  let blockDepth = 0
  let functionPending = false
  for (const seg of segs) {
    const words = shellWords(seg, isPowerShell)
    let index = 0
    let steps = 0
    let stopped = false
    let expectCommand = true
    let groupDepth = 0
    // Bash 续块由 then/do/else 等恢复命令位；PowerShell 块头等待开花括号。
    if (!isPowerShell) blockPending = false
    while (index < words.length && steps < 32) {
      steps += 1
      const token = words[index]
      const word = token.value
      // 函数定义的函数名/参数位不参与裸写判定，函数体左花括号后恢复命令位。
      if (functionPending) {
        if (!token.quoted) {
          const braceAt = word.indexOf('{')
          if (braceAt !== -1) {
            functionPending = false
            blockDepth += 1
            expectCommand = true
            if (braceAt + 1 < word.length) { token.value = word.slice(braceAt + 1); continue }
          }
        }
        index += 1
        continue
      }
      // 步骤A：块头关键字之后等待块体左花括号。Bash 的非花括号词一律跳过；
      // PowerShell 的条件表达式本身可执行（如 if (Remove-Item x)），
      // 继续按命令位/子表达式扫描直到块体左花括号。
      if (blockPending) {
        const braceAt = token.quoted ? -1 : word.indexOf('{')
        if (braceAt !== -1) {
          blockPending = false
          blockDepth += 1
          groupDepth = 0
          expectCommand = true
          if (braceAt + 1 < word.length) { token.value = word.slice(braceAt + 1); continue }
          index += 1
          continue
        }
        if (!isPowerShell) { index += 1; continue }
        if (!token.quoted && PS_SUBEXPR.test(word)) expectCommand = true
      }
      // 命令位分组在匹配的 ) 处收尾并恢复外层命令位。
      if (!token.quoted && groupDepth > 0 && word.startsWith(')')) {
        groupDepth -= 1
        expectCommand = true
        if (word.length > 1) { token.value = word.slice(1); continue }
        index += 1
        continue
      }
      // 步骤B：块体右花括号收尾（块深度出栈）；词首 } 后仍有文本时剥离并继续处理同一词元，
      // 以识别 }else{、}catch{ 等收块+续块+开块组合。真实块体收尾后回到命令位。
      if (!token.quoted && word.startsWith('}')) {
        if (blockDepth > 0) { blockDepth -= 1; expectCommand = true }
        if (word.length > 1) { token.value = word.slice(1); continue }
        index += 1
        continue
      }
      // 步骤C：只有命令位上的块体左花括号才开启可执行块（如独立脚本块）；
      // 参数位的花括号（echo { rm }、块内 ScriptBlock 字面量实参）按普通参数放行，不恢复命令位。
      if (!token.quoted && word.startsWith('{')) {
        if (expectCommand) {
          blockDepth += 1
          groupDepth = 0
          expectCommand = true
          if (word.length > 1) { token.value = word.slice(1); continue }
        }
        index += 1
        continue
      }
      // 步骤D：只有命令位才参与裸写动词判定
      if (expectCommand) {
        if (!token.quoted && word.toLowerCase() === 'function') {
          functionPending = true
          expectCommand = false
          index += 1
          continue
        }
        if (!isPowerShell && !token.quoted) {
          const joinedFunction = /^[A-Za-z_][A-Za-z0-9_]*\(\)(?:\{.*)?$/.test(word)
          const splitFunction = /^[A-Za-z_][A-Za-z0-9_]*$/.test(word) && words[index + 1]?.value === '()' && words[index + 2]?.value?.startsWith('{')
          if (joinedFunction || splitFunction) {
            const braceAt = word.indexOf('{')
            if (braceAt !== -1) {
              blockDepth += 1
              expectCommand = true
              if (braceAt + 1 < word.length) { token.value = word.slice(braceAt + 1); continue }
              index += 1
              continue
            } else {
              functionPending = true
              expectCommand = false
              index += splitFunction ? 2 : 1
              continue
            }
          }
        }
        if (isPowerShell) {
          if (PS_ASSIGN_LHS.test(word)) {
            const assignNext = words[index + 1]
            if (assignNext !== undefined && assignNext.value === '=') { index += 2; continue }
            if (assignNext !== undefined && assignNext.value.startsWith('=')) {
              const rhs = assignNext.value.slice(1)
              if (rhs !== '') { assignNext.value = rhs; index += 1; continue }
              index += 2
              continue
            }
          }
          const gluedAssign = PS_ASSIGN_GLUED.exec(word)
          if (gluedAssign !== null) {
            if (gluedAssign[1] !== '') { token.value = gluedAssign[1]; continue }
            index += 1
            continue
          }
          if (!token.quoted) {
            const subExpr = PS_SUBEXPR.exec(word)
            if (subExpr !== null) {
              if (subExpr[1] === '(' && !blockPending) groupDepth += 1
              token.value = subExpr[2]
              if (token.value === '') { index += 1; continue }
              continue
            }
          }
        }
        // Bash 分组 ( ... )：命令位剥离词首左括号，组内内容继续按命令位扫描。
        if (!isPowerShell && !token.quoted && word.startsWith('(')) {
          if (!blockPending) groupDepth += 1
          if (word.length > 1) { token.value = word.slice(1); continue }
          index += 1
          continue
        }
        if (isEnvAssignment(word)) { index += 1; continue }
        if (SHELL_PREFIX_WORDS.has(word)) {
          const commandWrapper = word === 'command'
          let queryOnly = false
          index += 1
          while (index < words.length) {
            const optionToken = words[index]
            const option = optionToken.value
            if (isEnvAssignment(option)) { index += 1; continue }
            if (option === '--') { index += 1; break }
            if (!option.startsWith('-')) break
            if (commandWrapper && (option === '-v' || option === '-V')) { queryOnly = true; break }
            if (commandWrapper) { index += 1; continue }
            if (WRAPPER_OPTION_WITH_VALUE.has(option) && index + 1 < words.length) index += 2
            else index += 1
          }
          if (queryOnly) { stopped = true; break }
          continue
        }
        if (isInnerShellWord(word)) {
          const inner = innerShellScript(words, index)
          if (inner === null || depth + 1 >= 4) return { rule: 'SHELL_UNCERTAIN', value: '' }
          const evidence = inner.cmd ? nestedEvidenceOf(inner.text)
            : inner.bash ? mutationTextEvidence(inner.text, BASH_MUTATION, BASH_BARE_WORDS, depth + 1)
            : mutationTextEvidence(inner.text, PWSH_MUTATION, PWSH_BARE_WORDS, depth + 1)
          if (evidence !== null) return evidence
          stopped = true
          break
        }
        // PowerShell 块头关键字与左花括号粘连（如 }else{、try{）时直接开块。
        if (isPowerShell && !token.quoted) {
          const attachedBrace = word.indexOf('{')
          if (attachedBrace > 0 && SHELL_BLOCK_HEAD_WORDS.has(word.slice(0, attachedBrace).toLowerCase())) {
            blockDepth += 1
            groupDepth = 0
            expectCommand = true
            if (attachedBrace + 1 < word.length) { token.value = word.slice(attachedBrace + 1); continue }
            index += 1
            continue
          }
        }
        // 段首块关键字先于块头关键字判定：do/else 同属两集合，而它们后面通常直接跟命令
        // （bash 的 while true; do touch f; done、if …; else rm x; fi），按块头处理会把
        // 其后整段命令吞掉漏拦；两者都只把后面的词留在命令位。
        const blockWord = isPowerShell ? word.toLowerCase() : word
        if (SHELL_BLOCK_SEGMENT_WORDS.has(blockWord)) { index += 1; continue }
        if (SHELL_BLOCK_HEAD_WORDS.has(blockWord)) { blockPending = true; index += 1; continue }
        if (isPowerShell && !token.quoted && PS_BLOCK_HEAD_GLUED.test(word)) {
          const braceAt = word.indexOf('{')
          if (braceAt !== -1) {
            blockDepth += 1
            groupDepth = 0
            expectCommand = true
            if (braceAt + 1 < word.length) { token.value = word.slice(braceAt + 1); continue }
            index += 1
            continue
          }
          blockPending = true
          const conditionAt = word.indexOf('(') + 1
          if (conditionAt < word.length) { token.value = word.slice(conditionAt); continue }
          index += 1
          continue
        }
        if (isPowerShell && word.toLowerCase() === 'return') { index += 1; continue }
        if (token.quoted) { index += 1; continue }
        // 纯 [fd]>&[fd] 流合并词元不执行命令，也不消耗后续命令位置（2>&1 rm -f x 的 rm 仍在命令位）。
        if (/^[0-9*]*>&[0-9*]+$/.test(word)) { index += 1; continue }
        if (!isPowerShell && (word === 'vi' || word === 'vim' || word === 'nano') && index + 1 < words.length) {
          return { rule: 'BASH_MUTATION', value: '' }
        }
        if (isPowerShell && PWSH_DOWNLOAD_COMMANDS.has(word.toLowerCase()) && hasPwshDownloadOutput(words, index + 1)) {
          return { rule: 'PWSH_MUTATION', value: '' }
        }
        const bareMatch = bareRe.exec(word)
        if (bareMatch !== null) {
          const rule = bareRuleOf(bareRe)
          const value = bareMatch[1]
          if (rule !== null && typeof value === 'string') return { rule, value }
        }
        expectCommand = false
        index += 1
        continue
      }
      // 步骤E：非命令位（参数位）整词一律放行；纯参数跳过不占用 32 次判定预算
      // （PowerShell 块头条件仍处于 blockPending 扫描中，照常计步）。
      if (!blockPending) steps -= 1
      index += 1
    }
    if (!stopped && index < words.length) return { rule: 'SHELL_UNCERTAIN', value: '' }
  }
  return null
}

function mutationEvidence(commandOf, exec, syntaxRe, bareRe) {
  const cmd = commandOf(exec)
  return cmd !== '' ? mutationTextEvidence(cmd, syntaxRe, bareRe, 0) : null
}

export function pwshMutationEvidence(exec) { return mutationEvidence(pwshCommandOf, exec, PWSH_MUTATION, PWSH_BARE_WORDS) }
export function bashMutationEvidence(exec) { return mutationEvidence(bashCommandOf, exec, BASH_MUTATION, BASH_BARE_WORDS) }
export function pwshMutationMatches(exec) { return pwshMutationEvidence(exec) !== null }
export function bashMutationMatches(exec) { return bashMutationEvidence(exec) !== null }
