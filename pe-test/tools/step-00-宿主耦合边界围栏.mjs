#!/usr/bin/env node
// 宿主边界静态围栏：仅使用 Node 内置模块，纯 W；扫描和 --print-doc 只读。
// --update 只回写本脚本的观测型字段；默认失败详情有上限，--full 保留完整详情。
import { chmodSync, lstatSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { recordTestAnomaly } from '../_shared/test-output.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { maintenance: ['--update', '--print-doc'] })

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))

// 扫描 index.js 与 lib/**/*.js；宿主文件的导出登记仍由 R7 核对。
// R5 只核对零触点清单，宿主文件不应进入该清单。
const HOST_SCOPE_PREFIX = 'lib/host/'

// R6 正则族：exec 对象接触守卫（对象级口径：覆盖成员访问/计算成员/解构/展开/遍历五类形态，只跑在剥离注释与字符串后的代码上）。
// 每条形态都带前置排除（(?<![\w$.]) 或按形态等价的结构前置，排除 obj.exec.name 与 execx.name 形态）与后置排除，
// 后置断言防 exec.deadline 在解构/遍历形态被二次命中。
const R6_FORMS = [
  { form: 'member', re: /(?<![\w$.])exec\??\.[A-Za-z_$][\w$]*/g },
  { form: 'computed', re: /(?<![\w$.])exec\s*\[/g },
  { form: 'destructure', re: /\}[ \t]*=[ \t]*exec(?![\.\w$])|\][ \t]*=[ \t]*exec(?![\.\w$])/g },
  { form: 'spread', re: /\{\s*\.\.\.\s*exec\b|\[\s*\.\.\.\s*exec\b|\(\s*\.\.\.\s*exec\b/g },
  { form: 'iterate', re: /Object\.(?:keys|values|entries)\s*\(\s*exec\b|\b(?:in|of)\s+exec(?![\.\w$])/g },
]

// R7：导出须完整登记；非宿主引用还受内部独占及按名登记限制。

// R3 观测正则族：ctx 成员访问 + inject 数组声明二元组计数（跑在剥离注释与字符串后的代码行上，与 R6 同口径）。
// 注意：ctx 正则只产观测事实（r3Hits.ctx：供 --update 回写、R5 判红与位置对照），不参与 R3 的 ctx 判定——ctx 判据见 collectCtxSites 与 BASELINE.R3.allowedCtx；
//       inject 正则仍是 R3 判据的一部分（文件 whitelist 第二分量与 total.inject 双重判红，见 checkR3），r3Hits.inject 同时供 --update 回写与 R5 判红。
const R3_KEYS = ['ctx', 'inject']
const R3_RULES = [
  { key: 'ctx', re: /(?<![\w$.])ctx(?!\w)\s*[.\[]/g, label: 'ctx 成员访问' },
  { key: 'inject', re: /\binject\s*[:=]\s*\[/g, label: 'inject 数组声明' },
]

// dispatchNote 基线（主会话独立统计复核，逐项字面量固定）：任何漂移都必须先改本表再改代码，
// 禁止用台账编号字符串或 Markdown 表格反推数值。
// ── R8／R9 采集器支撑：fs 方法名集合、第一实参五形态分类、宿主事实骨架正则 ─────────────────────
// 路径位方法 17 名（第一实参是路径）与 fd 位方法 10 名（第一实参是文件描述符）；
// BASELINE.R9.fdPositionMethods 必须与 FS_FD_METHODS 逐项同值。
const FS_PATH_METHODS = ['readFileSync', 'writeFileSync', 'appendFileSync', 'readdirSync', 'mkdirSync', 'rmSync', 'unlinkSync', 'statSync', 'lstatSync', 'existsSync', 'openSync', 'copyFileSync', 'renameSync', 'createReadStream', 'createWriteStream', 'cpSync', 'realpathSync']
const FS_FD_METHODS = ['closeSync', 'fchmodSync', 'fchownSync', 'fdatasyncSync', 'fstatSync', 'fsyncSync', 'ftruncateSync', 'futimesSync', 'readSync', 'writeSync']
// 在等长代码投影上定位 fs 调用，首实参从完整源码区间提取。
const FS_CALL_RE = new RegExp('(?<![\\w$.])(?:(?:fs|ops|fsOps)\\s*\\??\\.\\s*)?(' + FS_PATH_METHODS.concat(FS_FD_METHODS).join('|') + ')\\s*\\(', 'g')
// node:path 构造族：这几个 callee 的产物是「当场构造的路径」，不算授权函数产物，归 computed。
const PATH_BUILDER_CALLEES = ['join', 'resolve', 'dirname', 'basename', 'normalize', 'relative', 'parse', 'format']
// process.env 两副骨架：点访问的变量名直接在剥码行上取；方括号访问按等长偏移回读原文（字符串已剥成空格）。
const ENV_DOT_RE = /process\.env\s*\.\s*([A-Za-z_$][\w$]*)/g
const ENV_BRACKET_RE = /process\.env\s*\[/g
// 宿主根标识符：裸引用判红，obj.dshHomePath 成员访问不产生（前置断言排除 . 与词字符）。
const HOST_IDENTIFIER_RE = /(?<![\w$.])(dshHomePath|dshDataRoot)\b/g
// pathContext 对象构造按对象键记事实。
const PATH_CONTEXT_LITERAL_RE = /(?<![\w$.])pathContext\s*[=:]\s*\{/g
const PATH_CONTEXT_KEYS = ['workspaceRoot', 'hostDataRoot', 'hostCapabilities', 'additionalWorkspaceRoots']

// 在剥码文本上按嵌套分隔到达首实参末尾；未闭合不作为授权形态。
function firstArgRange(code, start) {
  const closing = []
  for (let index = start; index < code.length; index += 1) {
    const ch = code[index]
    if (ch === '(' || ch === '[' || ch === '{') closing.push({ '(': ')', '[': ']', '{': '}' }[ch])
    else if (ch === ')' || ch === ']' || ch === '}') {
      if (closing.length === 0) return { end: index, complete: ch === ')' }
      if (closing.pop() !== ch) return { end: index, complete: false }
    } else if (ch === ',' && closing.length === 0) return { end: index, complete: true }
  }
  return { end: code.length, complete: false }
}

// 纯函数：从第 openIndex 个左花括号按深度走查到匹配的右花括号（跨行）；越界或未闭合一律返回到文本末尾。
function braceRangeOf(code, openIndex) {
  const text = String(code)
  if (text[openIndex] !== '{') return { start: openIndex, end: text.length }
  let depth = 0
  let index = openIndex
  while (index < text.length) {
    const char = text[index]
    if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) return { start: openIndex, end: index }
    }
    index += 1
  }
  return { start: openIndex, end: text.length }
}

// 纯函数：R3 的 ctx 站点采集（跑在剥离注释与字符串后的等长代码文本上，与 R6 同口径）。
// 位置标记四类：① 第一实参位 —— 前邻（跳过空白）是 ( 且括号前标识符是 apply／createHostPort／createClientHost 时取该标识符；
// ② body:<函数名> —— 落在登记函数（标记取自 allowedMarks）的函数体内；③ other —— 其余一切位置。
// ④ spread —— 把 ctx 对象本身展开出去（{ ...ctx }／[...ctx]／f(...ctx)），是真实逃逸，单独一遍采集。
// spread 不在可登记标记集合内：allowedCtx 的登记项只描述 ①②③ 三类位置，把 spread 登记进去等于放行一次真实泄漏，
// 故 spread 永不登记、命中即判红（checkR3 按 marks.indexOf(position) < 0 判红，无需改判据）。
// 对象键豁免：前邻（跳过空白）是 { 或 , 且后邻（跳过空白）是 : 的 ctx 是键名、不携带宿主对象，不产出站点；
// { ctx } 简写（后邻为 }）与 { ctx: ctx } 的值位仍产出站点。返回 [{ offset, line, position }]（四类站点按 offset 升序合并）。
function collectCtxSites(codeText, allowedMarks) {
  const text = String(codeText)
  const marks = Array.isArray(allowedMarks) ? allowedMarks : []
  const callPositions = ['apply', 'createHostPort', 'createClientHost']
  const isBlank = (char) => char === ' ' || char === '\t' || char === '\n' || char === '\r'
  const isNameChar = (char) => /^[A-Za-z0-9_$]$/.test(char)
  const bodyRanges = []
  for (const mark of marks) {
    if (typeof mark !== 'string' || mark.indexOf('body:') !== 0) continue
    const name = mark.slice('body:'.length)
    if (/^[A-Za-z_$][\w$]*$/.test(name) === false) continue
    const declaration = new RegExp('function\\s+' + name + '\\s*\\(').exec(text)
    if (declaration === null) continue
    const openIndex = text.indexOf('{', declaration.index + declaration[0].length)
    if (openIndex < 0) continue
    bodyRanges.push({ name: name, range: braceRangeOf(text, openIndex) })
  }
  const sites = []
  const token = /(?<![\w$.])ctx(?!\w)/g
  let match = token.exec(text)
  while (match !== null) {
    const at = match.index
    let before = at - 1
    while (before >= 0 && isBlank(text[before])) before -= 1
    let after = at + 3
    while (after < text.length && isBlank(text[after])) after += 1
    const previous = before >= 0 ? text[before] : ''
    const next = after < text.length ? text[after] : ''
    if ((previous === '{' || previous === ',') && next === ':') {
      match = token.exec(text)
      continue
    }
    let position = 'other'
    if (previous === '(') {
      let tail = before - 1
      while (tail >= 0 && isBlank(text[tail])) tail -= 1
      const nameEnd = tail + 1
      while (tail >= 0 && isNameChar(text[tail])) tail -= 1
      const callee = text.slice(tail + 1, nameEnd)
      if (callPositions.indexOf(callee) >= 0) position = callee
    }
    if (position === 'other') {
      for (const body of bodyRanges) {
        if (at > body.range.start && at < body.range.end) {
          position = 'body:' + body.name
          break
        }
      }
    }
    let line = 1
    for (let cursor = 0; cursor < at; cursor += 1) {
      if (text[cursor] === '\n') line += 1
    }
    sites.push({ offset: at, line: line, position: position })
    match = token.exec(text)
  }
  // ④ spread 是独立的一遍采集：`...ctx` 里的 ctx 前邻是 .，会被上面 token 的前置断言排除，
  //    故单独扫一遍；位置标记为 spread（不在可登记标记集合内），最后与既有站点按 offset 升序合并。
  const spreadToken = /\.\.\.\s*ctx(?![\w$])/g
  let spreadMatch = spreadToken.exec(text)
  while (spreadMatch !== null) {
    const at = spreadMatch.index + (spreadMatch[0].length - 'ctx'.length)
    let line = 1
    for (let cursor = 0; cursor < at; cursor += 1) {
      if (text[cursor] === '\n') line += 1
    }
    sites.push({ offset: at, line: line, position: 'spread' })
    spreadMatch = spreadToken.exec(text)
  }
  sites.sort((left, right) => left.offset - right.offset)
  return sites
}


// 首实参必须整个表达式符合登记形态；注释及排版不改变分类。
function classifyPathArg(argRaw, complete) {
  const computed = { form: 'computed', callee: '' }
  if (!complete) return computed
  const lexed = lexSource(argRaw)
  const tokens = tokensOf(lexed)
  const at = (index) => tokens[index]?.text
  if (tokens.length === 0) return computed
  if (tokens.length === 1 && ['string', 'template'].includes(tokens[0].kind)) return { form: 'literal', callee: '' }
  if (tokens.length === 1 && tokens[0].kind === 'word') return { form: 'variable', callee: '' }
  if (tokens[0].kind === 'word' && tokens.length >= 3 && tokens.length % 2 === 1 &&
      tokens.slice(1).every((token, index) => index % 2 === 0 ? ['.', '?.'].includes(token.text) : token.kind === 'word')) return { form: 'member', callee: '' }
  if (tokens[0].kind === 'word' && at(1) === '(' && matchingToken(tokens, 1) === tokens.length - 1 && !PATH_BUILDER_CALLEES.includes(at(0))) {
    return { form: 'call', callee: at(0) }
  }
  return computed
}

const BASELINE = {
  R1: {
    // 外部包静态 import 包级白名单（非相对、非 node: 说明符；node: 内建归宿主地盘侧规则，本表不纳管）。（同时约束文件级说明符多重集）。
    allowedPackages: [],
    whitelist: {
    },
  },
  R2: {
    // createRequire 白名单：标识符出现次数（import 声明 1 处 + 调用 1 处 = 2）。
    whitelist: {
      'lib/preset-yaml.js': 2,
    },
  },
  R3: {
    // 二元组顺序固定为 ctx/inject；合计数值见下方 total 字段（观测型，由 --update 生成，本注释不再手维护）。
    // ctx 侧判据是「位置白名单」：allowedCtx 登记允许持有宿主 ctx 的位置标记 —— 第一实参位（apply／createHostPort／createClientHost）
    // 或 body:<函数名> 的函数体内位置；站点不在登记表里即判红（报「ctx 出现在未登记位置」）。
    // 对象键位置的 ctx（host.on('agent/error', (payload) => recordAgentError(payload, { ctx: host }))）是键名、不携带宿主对象，靠对象键豁免不产出站点。
    // allowedCtx 是策略型：--update 永不回写，新增合法位置必须人工评审后逐项登记（登记内容必须与代码真实位置一致，禁止放宽迎合现状）。
    // whitelist 的 ctx 分量与 total.ctx 已不参与判定，仅由 --update 维护保留为对照（inject 分量与 total.inject 仍是计数判据）。
    allowedCtx: {
      'index.js': ['apply', 'createHostPort'],
      'lib/settings.js': ['apply', 'createHostPort'],
      'lib/client.js': ['apply', 'createClientHost', 'body:createClientHost'],
    },
    whitelist: {
      'index.js': [0, 1],
      'lib/settings.js': [0, 1],
      'lib/client.js': [8, 1],
      'lib/client-carrier.js': [0, 1],
    },
    total: { ctx: 8, inject: 4 },
  },
  R4: {
    // 宿主事件字面量：13 项显式清单（带引号精确 token 计数，tool/ptc-dispatch 不吸收 -start）。
    events: [
      'tool/call',
      'tool/result',
      'user/message',
      'assistant/message',
      'system/message',
      'developer/message',
      'request/header',
      'sandbox/mode',
      'subagent/descriptor',
      'subagent/catalog',
      'turn/end',
      'tool/ptc-dispatch',
      'tool/ptc-dispatch-start',
    ],
    // 排除项：agent/* 与 tools/* 钩子名（不进 R4 事件清单，也不单独登记 R3 位置）、内部钩子名与血缘行。
    excludedHooks: [
      'agent/created',
      'agent/pre-step',
      'agent/request-finish',
      'agent/disposed',
      'agent/request',
      'agent/inbox/claimed',
      'agent/error',
      'system-prompt/assemble',
      'tools/pre-execute',
      'tools/post-execute',
      'tools/change',
      'model/selection',
      'internal/update',
      'plugin-manager/operation',
      'agent-preset/selected',
    ],
    // 基线：各文件逐事件分解见下方 whitelist（观测型，数值由 --update 生成，本注释不再手维护）。
    whitelist: {
      'index.js': { 'user/message': 2, 'developer/message': 1, 'request/header': 1, 'turn/end': 1 },
      'lib/agent-runtime.js': { 'sandbox/mode': 1 },
    },
  },
  R5: {
    // 零触点 24 文件：R1-R4 全部必须 0 命中。
    zeroTouchFiles: [
      'lib/gate-words.js',
      'lib/log-retention.js',
      'lib/path-policy.js',
      'lib/plan-draft-tool.js',
      'lib/preset-defaults.generated.js',
      'lib/preset-settings.js',
      'lib/role-contract.js',
      'lib/run-code-scanner.js',
      'lib/runtime-static.js',
      'lib/save-contract.js',
      'lib/save-persistence.js',
      'lib/save-plan-markdown-parser.js',
      'lib/save-plan-model-summary.js',
      'lib/save-plan-render.js',
      'lib/save-plan-shared-checks.js',
      'lib/save-plan-spec.js',
      'lib/save-plan-validation-diagnostics.js',
      'lib/save-plan-validation.js',
      'lib/save-probe-validation.js',
      'lib/sdk-text-cache.js',
      'lib/settings-contract.js',
      'lib/usage-ledger-background.js',
      'lib/usage-ledger-protocol.js',
      'lib/usage-ledger-worker.js',
    ],
  },
  R6: {
    // exec 形状直读守卫：除 lib/host/ 前缀（免检）外，exec.<字段> 直读一律判红。
    // 策略型：允许读取的位置是人的决定，不是可观测计数 —— 本清单只能人工评审后手改，--update 永不回写。
    // 现口径：exec 形状知识只有宿主适配层一处真源，其余模块一律经 toolExecutionOf(exec) 取 DTO。
    // 当前无额外豁免：exec 形状只允许 lib/host 前缀内读取；该清单为策略型，将来若确有非 host 文件需要豁免再人工登记。
    allowedFiles: [],
  },
  R7: {
    // allowedExports 统一登记声明；internalOnlyFiles 禁止非宿主引用，不增加对外许可。
    // imports 是可回写的非宿主导入观测。
    internalOnlyFiles: ['lib/host/scope-registry.js'],
    allowedExports: {
      'lib/host/paths.js': ['rootFact', 'documentFact', 'sameRoot', 'pathRootsOverlap', 'profileFacts', 'hostCapabilitiesOf', 'pathContextFor', 'settingsPathContext', 'installAnchorOf'],
      'lib/host/services.js': ['SERVICES', 'SERVICE_KEYS', 'SERVICE_COUNT', 'serviceGet', 'serviceGetUncaught', 'serviceGetOrProperty', 'probeService', 'hasService', 'configEditorOf', 'dshHomeProviderOf', 'appReadyOf', 'userQuestionsOf'],
      'lib/host/contract.js': ['CONTRACT_VERSION', 'EVENT', 'EVENT_KINDS', 'SPEAKER', 'SPEAKER_VALUES', 'SESSION_ORIGIN', 'DESCRIPTOR_MODE', 'SESSION_HEADER_KEYS', 'USAGE_KEYS', 'SESSION_EVENT_BASE_KEYS', 'EVENT_FIELDS', 'isSessionHeader', 'isUsage', 'sessionEventProblems', 'isSessionEvent', 'isSessionEventSequence'],
      'lib/host/session-events.js': ['HOST_EVENT_KINDS', 'toSessionEventDto', 'toSessionEventDtos', 'sessionEventDtosOfLease', 'sessionEventDtosOfSnapshot', 'filterSessionEventDtos', 'countSessionEventDtos', 'hasAdmittedHumanMessage'],
      'lib/host/tools.js': ['TOOLS_METHODS', 'TOOLS_METHOD_KEYS', 'TOOLS_METHOD_COUNT', 'toolsServiceOf', 'hasToolsMethod', 'toolSchemas', 'toolDefinitions', 'restrictableNamesOf', 'restrictTools', 'includeRegistry'],
      'lib/host/tool-subset.js': ['createToolSubset'],
      'lib/host/assembly.js': ['ASSEMBLY_SHAPE_FIELDS', 'assemblyPresentationInputOf', 'withPresentationParts', 'toolRegistryOf', 'toolSchemaSourceOf', 'escalationSchemaFieldsOf', 'dshToolsEntryPath', 'loadSdkRendererModule', 'sdkRenderFunctionOf'],
      'lib/host/usage-log.js': ['SESSION_LOG_FILE_NAME', 'SESSION_LOG_VERSION', 'USAGE_TOKEN_KEYS', 'SESSION_LOG_EVENT_TYPES', 'USAGE_ROW_KEYS', 'SESSION_FACTS_KEYS', 'SESSION_LOG_PARSE_KEYS', 'USAGE_ERROR_ROW_KEYS', 'USAGE_ROLE', 'FIRST_FRAME_IDENTITY_KEYS', 'zstdFrameEndAt', 'logLinesOf', 'firstFrameRangeWithin', 'emptySessionIdentityOf', 'firstFrameSessionOf', 'sessionFactsOf', 'resolvedSessionFactsOf', 'usageRowOf', 'parseSessionLogText', 'usageErrorRowOf', 'usageErrorLineOf'],
      'lib/host/tool-execution.js': ['TOOL_EXECUTION_FIELDS', 'TOOL_EXECUTION_FIELD_KEYS', 'TOOL_EXECUTION_FIELD_COUNT', 'ARGS_STATE', 'TOOL_EXECUTION_DTO_KEYS', 'toolExecutionOf', 'toolNameOf', 'toolArgsOf', 'toolCallIdsOf', 'isSubToolCall'],
      'lib/host/port.js': ['createHostPort', 'createScopedPort', 'scopedPortOf', 'onCommittedStepEnd'],
      'lib/host/schema.js': ['F', 'fieldOf', 'toHostSchema'],
      'lib/host/llm-message.js': ['userMessageOf', 'developerMessageOf'],
      'lib/host/model-selection.js': ['readMainModelSelection', 'preflightResolvedModelSelection'],
      'lib/host/plugin-mount.js': ['mountPlugin', 'disposePlugins', 'bindPresentationPolicy'],
      'lib/host/agent-preset.js': ['loadAgentPresetAdapter'],
      'lib/host/agent-identity.js': ['targetAgentPresetOf', 'mcpAgentLineageFactsOf'],
      'lib/host/prune-state.js': ['pruneStateOf'],
      'lib/host/scope-registry.js': ['registerScope', 'rawScopeOf', 'rootTokenOf', 'rootOfToken'],
      'lib/host/dispatch-notice-bus.js': ['dispatchNoticeBusOf'],
      'lib/host/workspace-roots.js': ['additionalWorkspaceRootsOf'],
    },
    imports: {
      'lib/agent-runtime.js': ['lib/host/tools.js:toolSchemas', 'lib/host/tools.js:toolsServiceOf', 'lib/host/port.js:scopedPortOf'],
      'lib/agent-session.js': ['lib/host/contract.js:EVENT', 'lib/host/contract.js:SESSION_ORIGIN', 'lib/host/session-events.js:toSessionEventDtos', 'lib/host/port.js:scopedPortOf'],
      'lib/assembly-presentation.js': ['lib/host/assembly.js:assemblyPresentationInputOf', 'lib/host/assembly.js:dshToolsEntryPath', 'lib/host/assembly.js:loadSdkRendererModule', 'lib/host/assembly.js:sdkRenderFunctionOf', 'lib/host/assembly.js:toolRegistryOf', 'lib/host/assembly.js:toolSchemaSourceOf', 'lib/host/assembly.js:withPresentationParts', 'lib/host/assembly.js:escalationSchemaFieldsOf'],
      'lib/extra-plan-gate-tool.js': ['lib/host/tool-execution.js:toolExecutionOf'],
      'lib/gate-decisions.js': ['lib/host/contract.js:EVENT', 'lib/host/contract.js:SPEAKER', 'lib/host/session-events.js:toSessionEventDto', 'lib/host/tool-execution.js:ARGS_STATE', 'lib/host/tool-execution.js:toolExecutionOf', 'lib/host/contract.js:EVENT_KINDS', 'lib/host/session-events.js:toSessionEventDtos'],
      'lib/planner-budget.js': ['lib/host/contract.js:EVENT', 'lib/host/contract.js:SPEAKER', 'lib/host/session-events.js:toSessionEventDtos', 'lib/host/llm-message.js:userMessageOf'],
      'lib/run-code-static.js': ['lib/host/tool-execution.js:ARGS_STATE', 'lib/host/tool-execution.js:toolExecutionOf'],
      'lib/runtime-lifecycle.js': ['lib/host/tool-execution.js:toolExecutionOf'],
      'lib/save-source-verification.js': ['lib/host/tool-execution.js:toolExecutionOf'],
      'lib/save-tool-factories.js': ['lib/host/tool-execution.js:toolExecutionOf'],
      'lib/settings.js': ['lib/host/paths.js:settingsPathContext', 'lib/host/services.js:SERVICES', 'lib/host/services.js:appReadyOf', 'lib/host/services.js:serviceGet', 'lib/host/plugin-mount.js:bindPresentationPolicy', 'lib/host/plugin-mount.js:disposePlugins', 'lib/host/plugin-mount.js:mountPlugin', 'lib/host/port.js:createHostPort', 'lib/host/prune-state.js:pruneStateOf', 'lib/host/schema.js:F', 'lib/host/schema.js:fieldOf', 'lib/host/schema.js:toHostSchema'],
      'lib/shell-mutation.js': ['lib/host/tool-execution.js:ARGS_STATE', 'lib/host/tool-execution.js:toolExecutionOf'],
      'lib/usage-ledger.js': ['lib/host/usage-log.js:SESSION_LOG_FILE_NAME', 'lib/host/usage-log.js:SESSION_LOG_VERSION', 'lib/host/usage-log.js:USAGE_TOKEN_KEYS', 'lib/host/usage-log.js:emptySessionIdentityOf', 'lib/host/usage-log.js:firstFrameRangeWithin', 'lib/host/usage-log.js:firstFrameSessionOf', 'lib/host/usage-log.js:logLinesOf', 'lib/host/usage-log.js:parseSessionLogText', 'lib/host/usage-log.js:usageErrorLineOf'],
      'index.js': ['lib/host/llm-message.js:developerMessageOf', 'lib/host/paths.js:installAnchorOf', 'lib/host/paths.js:pathContextFor', 'lib/host/paths.js:profileFacts', 'lib/host/port.js:createHostPort', 'lib/host/schema.js:F', 'lib/host/schema.js:toHostSchema', 'lib/host/services.js:SERVICES', 'lib/host/services.js:serviceGetUncaught', 'lib/host/tool-execution.js:toolExecutionOf', 'lib/host/tools.js:TOOLS_METHODS', 'lib/host/tools.js:hasToolsMethod', 'lib/host/tools.js:restrictTools', 'lib/host/tools.js:restrictableNamesOf', 'lib/host/tool-subset.js:createToolSubset', 'lib/host/tools.js:includeRegistry', 'lib/host/agent-identity.js:targetAgentPresetOf', 'lib/host/services.js:userQuestionsOf', 'lib/host/port.js:onCommittedStepEnd', 'lib/host/dispatch-notice-bus.js:dispatchNoticeBusOf', 'lib/host/session-events.js:hasAdmittedHumanMessage', 'lib/host/workspace-roots.js:additionalWorkspaceRootsOf', 'lib/host/model-selection.js:readMainModelSelection'],
      'lib/model-routing.js': ['lib/host/llm-message.js:userMessageOf', 'lib/host/model-selection.js:preflightResolvedModelSelection', 'lib/host/model-selection.js:readMainModelSelection'],
      'lib/preset-sync.js': ['lib/host/agent-preset.js:loadAgentPresetAdapter', 'lib/host/plugin-mount.js:disposePlugins', 'lib/host/plugin-mount.js:mountPlugin', 'lib/host/services.js:SERVICES'],
      'lib/gate-state-notice.js': ['lib/host/llm-message.js:userMessageOf'],
      'lib/plan-draft-tool.js': ['lib/host/tool-execution.js:toolExecutionOf'],
      'lib/subagent-mcp-policy.js': ['lib/host/agent-identity.js:mcpAgentLineageFactsOf', 'lib/host/tools.js:restrictTools', 'lib/host/tools.js:restrictableNamesOf', 'lib/host/tools.js:toolDefinitions'],
    },
  },
  R8: {
    // 宿主事实旁路守卫：策略型 forbiddenSpecifiers／forbiddenIdentifiers／allowedEnvReads 只能人工评审后手改，--update 永不回写。
    // 观测型 facts：非 host 文件的 kind:value 多重集（specifier:node:os／env:DSH_*／identifier:dshHomePath），--update 从扫描事实回写。
    forbiddenSpecifiers: ['node:os'],
    forbiddenIdentifiers: ['dshHomePath', 'dshDataRoot'],
    allowedEnvReads: {
      'lib/live-config.js': ['DSH_EXTRA_PLAN_CONFIG_PATH'],
    },
    facts: {
      'lib/live-config.js': ['env:DSH_EXTRA_PLAN_CONFIG_PATH'],
    },
  },
  R9: {
    // 路径授权链守卫：策略型 fdPositionMethods／allowedPathArgs／allowedCallees 只能人工评审后手改，--update 永不回写。
    // fd 位变量是 fd 位的唯一豁免登记：lib/save-persistence.js 的 fd 变量来自同文件 ops.openSync(path, 'wx') 的返回值，
    // 它的 openSync 路径位调用由同文件的 allowedPathArgs 登记覆盖，故 fd 位置只登记 fd 这一个变量名。
    // writeFileSync 不进 fdPositionMethods：放进 fd 位会放过 usage-ledger 的真实路径写点，改 writeSync 又引入部分写入语义风险。
    // 观测型 callFacts：非 host 文件的 method/argForm 多重集，--update 从扫描事实回写。
    fdPositionMethods: ['closeSync', 'fchmodSync', 'fchownSync', 'fdatasyncSync', 'fstatSync', 'fsyncSync', 'ftruncateSync', 'futimesSync', 'readSync', 'writeSync'],
    allowedPathArgs: {
      'lib/live-config.js': ['path'],
      'lib/log-retention.js': ['realPath'],
      'lib/model-routing.js': ['diagPath'],
      'lib/path-policy.js': ['cursor', 'rootRealPath'],
      'lib/plan-draft-tool.js': ['draftPath', 'path'],
      'lib/preset-sync.js': ['installAnchor'],
      'lib/runtime-diagnostics.js': ['path'],
      'lib/save-persistence.js': ['dir', 'fd', 'path', 'restoreTmp', 'temp'],
      'lib/save-source-verification.js': ['realPath'],
      'lib/usage-ledger.js': ['filePath', 'lockPath', 'readPath', 'temp'],
    },
    allowedCallees: {
      'lib/preset-sync.js': ['assetReadTarget', 'resourceReadTarget'],
      'lib/usage-ledger.js': ['sessionReadPath'],
    },
    callFacts: {
      'lib/live-config.js': ['readFileSync/member', 'statSync/variable', 'statSync/variable'],
      'lib/log-retention.js': ['createReadStream/member', 'createReadStream/variable', 'createWriteStream/member', 'existsSync/member', 'readdirSync/member', 'renameSync/member', 'statSync/variable', 'unlinkSync/member'],
      'lib/model-routing.js': ['appendFileSync/variable'],
      'lib/path-policy.js': ['lstatSync/variable', 'realpathSync/member', 'realpathSync/member', 'realpathSync/variable', 'statSync/member', 'statSync/variable', 'lstatSync/member', 'realpathSync/member', 'statSync/member', 'closeSync/variable', 'fstatSync/variable', 'openSync/member'],
      'lib/plan-draft-tool.js': ['readFileSync/variable', 'unlinkSync/variable'],
      'lib/preset-sync.js': ['readFileSync/call', 'readFileSync/call', 'readFileSync/call'],
      'lib/runtime-diagnostics.js': ['appendFileSync/variable', 'mkdirSync/member'],
      'lib/save-persistence.js': ['closeSync/variable', 'existsSync/member', 'existsSync/member', 'existsSync/member', 'existsSync/member', 'existsSync/member', 'existsSync/variable', 'fstatSync/variable', 'lstatSync/member', 'lstatSync/variable', 'mkdirSync/variable', 'mkdirSync/variable', 'openSync/variable', 'readFileSync/member', 'readFileSync/member', 'renameSync/member', 'renameSync/member', 'renameSync/variable', 'unlinkSync/member', 'unlinkSync/variable', 'unlinkSync/variable', 'writeFileSync/member', 'writeFileSync/member', 'writeFileSync/variable'],
      'lib/save-source-verification.js': ['readFileSync/member', 'statSync/variable', 'closeSync/variable', 'fstatSync/variable', 'openSync/variable', 'readSync/variable'],
      'lib/usage-ledger.js': ['appendFileSync/member', 'closeSync/variable', 'closeSync/variable', 'fstatSync/variable', 'lstatSync/member', 'mkdirSync/member', 'openSync/variable', 'openSync/variable', 'readFileSync/call', 'readFileSync/variable', 'readFileSync/variable', 'readSync/variable', 'renameSync/variable', 'statSync/call', 'statSync/call', 'unlinkSync/member', 'unlinkSync/variable', 'writeFileSync/variable', 'writeSync/variable', 'renameSync/member'],
    },
  },
}

// ── B1-1 基线字段分组：观测型可自动化，策略型只能人工维护 ─────────────────────────────
// 观测型：只描述「代码现状」的计数与清单，--update 允许从扫描事实回写。
const OBSERVED_FIELDS = [
  ['R1', 'whitelist'],
  ['R2', 'whitelist'],
  ['R3', 'whitelist'],
  ['R3', 'total'],
  ['R4', 'whitelist'],
  ['R7', 'imports'],
  ['R8', 'facts'],
  ['R9', 'callFacts'],
]
// 策略型不得自动化：--update 永不回写，必须人工评审后手改；否则新增一个宿主包 import 会被自动写进白名单，围栏将自我废掉。
const POLICY_FIELDS = [
  ['R1', 'allowedPackages'],
  ['R3', 'allowedCtx'],
  ['R4', 'events'],
  ['R4', 'excludedHooks'],
  ['R5', 'zeroTouchFiles'],
  ['R6', 'allowedFiles'],
  ['R7', 'allowedExports'],
  ['R7', 'internalOnlyFiles'],
  ['R8', 'forbiddenSpecifiers'],
  ['R8', 'forbiddenIdentifiers'],
  ['R8', 'allowedEnvReads'],
  ['R9', 'fdPositionMethods'],
  ['R9', 'allowedPathArgs'],
  ['R9', 'allowedCallees'],
]

// 纯函数：把 [路径, 文本] 列表归一化为扫描范围（index.js + lib/**/*.js）内的 Map，analyze 与基线观测共用。
// baseline 只用来取 R4 事件口径；默认真实基线，自测注入合成基线。
function scanSources(sources, baseline = BASELINE) {
  const list = Array.isArray(sources) ? sources : []
  const scanned = new Map()
  for (const entry of list) {
    if (!Array.isArray(entry) || entry.length < 2) continue
    const file = normalizePath(entry[0])
    if (!isScannedPath(file)) continue
    const text = entry[1] === undefined || entry[1] === null ? '' : String(entry[1])
    scanned.set(file, scanOne(file, text, baseline.R4, baseline.R3.allowedCtx))
  }
  return scanned
}

// 稳定键序：先沿用当前基线的键序，新键按字典序追加 —— 保证 --update 连跑两次字节不变。
function orderedKeys(previous, observed) {
  const record = previous !== null && typeof previous === 'object' ? previous : {}
  const keys = []
  for (const key of Object.keys(record)) {
    if (observed.indexOf(key) >= 0) keys.push(key)
  }
  const fresh = observed.filter((key) => keys.indexOf(key) < 0).sort()
  return keys.concat(fresh)
}

// 多重集稳定序：先沿用当前基线顺序（同值可重复），新出现的值按字典序追加。
function orderedValues(previous, observed) {
  const pool = observed.slice()
  const values = []
  for (const value of previous) {
    const at = pool.indexOf(value)
    if (at < 0) continue
    pool.splice(at, 1)
    values.push(value)
  }
  for (const value of pool.slice().sort()) values.push(value)
  return values
}

function messageOf(error) {
  return String(error && error.message ? error.message : error)
}

// 顺序无关的 JSON 视图：只用于「回写前后是否等价」比较，不参与任何判定。
function canonicalJson(value) {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + canonicalJson(value[key])).join(',') + '}'
  }
  return JSON.stringify(value)
}

// 多重集字段清单：这四项的值是 file → string[] 多重集，写盘走 orderedValues（既有顺序优先、新值字典序追加），
// 与扫描事实里的数组顺序本就不同，只能在「回写后是否等价」比较里排序，不能据此判定被改动。
// 不得改成让 canonicalJson 对数组一律排序：R3.whitelist 的值是有序二元组 [ctx, inject]，排序会破坏语义。
const MULTISET_OBSERVED_FIELDS = new Set(['R1.whitelist', 'R7.imports', 'R8.facts', 'R9.callFacts'])

// 比较视图：多重集字段的每个值数组先 slice().sort() 成新数组再交给比较；其余情况原样返回。不改入参，不参与判定。
function compareViewOf(value, multiset) {
  if (!multiset) return value
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
  const view = {}
  for (const key of Object.keys(value)) {
    const entry = value[key]
    view[key] = Array.isArray(entry) ? entry.slice().sort() : entry
  }
  return view
}

function failureOf(rule, file, line, message, text) {
  return {
    rule,
    file,
    line: line === undefined || line === null ? 0 : line,
    message,
    text: text === undefined || text === null ? '' : text,
  }
}

function normalizePath(value) {
  return String(value === undefined || value === null ? '' : value).replace(/\\/g, '/').replace(/^\.\//, '')
}

function isScannedPath(file) {
  return file === 'index.js' || (file.startsWith('lib/') && file.endsWith('.js'))
}

function isHostScoped(file) {
  return file.startsWith(HOST_SCOPE_PREFIX)
}

// 共用等长代码投影及字面量区间；只覆盖围栏使用的词法关系，不执行源码。
const REGEX_START_CHARS = '(,=:[!&|?{};+-*%<>^~'
const REGEX_START_WORDS = ['return', 'typeof', 'case', 'in', 'of', 'do', 'else', 'yield', 'await', 'void', 'delete', 'new', 'instanceof', 'default', 'throw']

function isRegexStart(code, at, literalEnds) {
  let index = at - 1
  while (index >= 0 && /\s/.test(code[index])) {
    if (literalEnds.has(index)) return false
    index -= 1
  }
  if (code[index] === ')') {
    let depth = 1
    while (--index >= 0) {
      if (code[index] === ')') depth += 1
      if (code[index] === '(' && --depth === 0) break
    }
    return index >= 0 && /(?:^|[^\w$.])(?:if|while|for|with)\s*$/.test(code.slice(0, index).join(''))
  }
  if (index < 0 || REGEX_START_CHARS.includes(code[index])) return true
  if (!/[\w$]/.test(code[index])) return false
  const end = index + 1
  while (index >= 0 && /[\w$]/.test(code[index])) index -= 1
  return REGEX_START_WORDS.includes(code.slice(index + 1, end).join(''))
}

function lexSource(text) {
  const source = String(text ?? '')
  const code = source.split('')
  const literals = new Map()
  const literalEnds = new Set()
  const lines = source.split(/\r?\n/)
  const ends = []
  for (let index = source.indexOf('\n'); index >= 0; index = source.indexOf('\n', index + 1)) ends.push(index)
  function site(offset) {
    let low = 0, high = ends.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if (ends[mid] < offset) low = mid + 1; else high = mid
    }
    return { line: low + 1, text: (lines[low] ?? '').trim() }
  }
  function hide(start, end) {
    for (let i = start; i < end; i += 1) if (source[i] !== '\n' && source[i] !== '\r') code[i] = ' '
  }
  function scan(start, interpolation = false) {
    let depth = 0
    let i = start
    while (i < source.length) {
      const ch = source[i], next = source[i + 1]
      if (ch === '}' && interpolation && depth === 0) return i + 1
      if (ch === '{') depth += 1; else if (ch === '}') depth -= 1
      if (ch === '/' && (next === '/' || next === '*')) {
        const marker = next === '/' ? '\n' : '*/'
        const ending = source.indexOf(marker, i + 2)
        const end = ending < 0 ? source.length : ending + (next === '*' ? 2 : 0)
        hide(i, end); i = end; continue
      }
      if (ch === '/' && isRegexStart(code, i, literalEnds)) {
        let cursor = i + 1, inClass = false
        while (cursor < source.length && !/[\r\n]/.test(source[cursor])) {
          const c = source[cursor++]
          if (c === '\\') { cursor += 1; continue }
          if (c === '[') inClass = true; else if (c === ']') inClass = false
          if (c === '/' && !inClass) {
            while (/[A-Za-z]/.test(source[cursor] ?? '')) cursor += 1
            literals.set(i, { kind: 'regex', start: i, end: cursor, text: '' })
            literalEnds.add(cursor - 1)
            hide(i, cursor); i = cursor; break
          }
        }
        if (i === cursor) continue
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        const from = i++
        hide(from, i)
        let interpolated = false, closed = false
        while (i < source.length) {
          if (source[i] === '\\') { const end = Math.min(i + 2, source.length); hide(i, end); i = end; continue }
          if (source[i] === ch) { hide(i, ++i); closed = true; break }
          if (ch === '`' && source[i] === '$' && source[i + 1] === '{') {
            interpolated = true
            // 保留插值的花括号，使嵌套表达式仍可配对。
            hide(i, i + 1); i = scan(i + 2, true); continue
          }
          hide(i, i + 1); i += 1
        }
        const kind = ch === '`' ? 'template' : 'string'
        const raw = closed && !interpolated ? source.slice(from + 1, i - 1) : null
        literals.set(from, { kind, start: from, end: i, text: '', raw })
        if (closed) literalEnds.add(i - 1)
        continue
      }
      i += 1
    }
    return i
  }
  scan(0)
  return { code: code.join(''), literals, site, source }
}

// 模块语法与形态判定按 token 处理；位置来自原文而不是重新拼接的字符串。
function tokensOf(lexed) {
  const tokens = []
  const word = /[$_\p{ID_Start}][$\u200c\u200d\p{ID_Continue}]*/uy
  for (let i = 0; i < lexed.code.length;) {
    const literal = lexed.literals.get(i)
    if (literal) { tokens.push(literal); i = literal.end; continue }
    if (/\s/.test(lexed.code[i])) { i += 1; continue }
    word.lastIndex = i
    const hit = word.exec(lexed.code)
    const text = hit?.[0] ?? (lexed.code.startsWith('...', i) ? '...' : lexed.code.startsWith('?.', i) ? '?.' : lexed.code[i])
    tokens.push({ kind: hit === null ? 'punct' : 'word', text, start: i, end: i + text.length })
    i += text.length
  }
  return tokens
}

const CLOSE = { '(': ')', '[': ']', '{': '}' }
function matchingToken(tokens, start) {
  const closing = []
  for (let i = start; i < tokens.length; i += 1) {
    const text = tokens[i].text
    if (Object.hasOwn(CLOSE, text)) closing.push(CLOSE[text])
    else if (text === ')' || text === ']' || text === '}') {
      if (closing.pop() !== text) return -1
      if (closing.length === 0) return i
    }
  }
  return -1
}
// 静态模块说明符与导出名可使用字符串字面量；按值解码，不执行源码。
function literalValue(token) {
  if (token?.raw == null) return null
  const simple = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' }
  return token.raw.replace(/\\(?:u\{([\da-f]+)\}|u([\da-f]{4})|x([\da-f]{2})|(\r\n|[\s\S]))/gi, (_, wide, code, byte, escaped) => {
    if (wide !== undefined) return String.fromCodePoint(parseInt(wide, 16))
    if (code !== undefined || byte !== undefined) return String.fromCharCode(parseInt(code ?? byte, 16))
    if (escaped === '\r\n' || escaped === '\r' || escaped === '\n') return ''
    return Object.hasOwn(simple, escaped) ? simple[escaped] : escaped
  })
}

function nextLiteral(lexed, start) {
  for (let i = start; i < lexed.code.length; i += 1) {
    if (lexed.literals.has(i)) return lexed.literals.get(i)
    if (!/\s/.test(lexed.code[i])) break
  }
  return null
}

function tokenName(token) {
  return token?.kind === 'word' ? token.text : token?.kind === 'string' ? literalValue(token) : null
}

function namedSpecifiers(tokens, start, end) {
  const names = []
  for (let i = start + 1; i < end;) {
    const original = tokenName(tokens[i++])
    let as = original
    if (tokens[i]?.text === 'as') { as = tokenName(tokens[i + 1]); i += 2 }
    if (original !== null && as !== null) names.push({ original, as })
    while (i < end && tokens[i].text !== ',') i += 1
    i += 1
  }
  return names
}

// 变量声明中的绑定名（包括对象/数组模式）；初始化值及默认值不计为导出。
function expressionEnd(tokens, start, lexed, stopAtLine) {
  const continuation = /^[.+*?%<>&=!|^:\-/]$/
  for (let i = start; i < tokens.length; i += 1) {
    const token = tokens[i]
    if ([',', ';', '}', ']', ')'].includes(token.text)) return i
    if (stopAtLine && i > start && lexed.source.slice(tokens[i - 1].end, token.start).includes('\n') &&
        !continuation.test(tokens[i - 1].text) && !continuation.test(token.text) &&
        !['(', '[', '?.', 'in', 'instanceof'].includes(token.text) && token.kind !== 'template') return i
    if (Object.hasOwn(CLOSE, token.text)) {
      const close = matchingToken(tokens, i)
      if (close < 0) return tokens.length
      i = close
    }
  }
  return tokens.length
}

function bindingNames(tokens, start, names, lexed) {
  let i = tokens[start]?.text === '...' ? start + 1 : start
  const open = tokens[i]?.text
  if (open !== '[' && open !== '{') {
    if (tokens[i]?.kind === 'word') names.push(tokens[i].text)
    return i + 1
  }
  const end = matchingToken(tokens, i)
  if (end < 0) return tokens.length
  for (i += 1; i < end;) {
    if (tokens[i].text === ',') { i += 1; continue }
    if (open === '{' && tokens[i].text === '[') {
      const keyEnd = matchingToken(tokens, i)
      if (keyEnd < 0) return end + 1
      i = keyEnd + 2
    } else if (open === '{' && tokens[i + 1]?.text === ':') i += 2
    i = bindingNames(tokens, i, names, lexed)
    if (tokens[i]?.text === '=') i = expressionEnd(tokens, i + 1, lexed, false)
  }
  return end + 1
}

function moduleRecords(lexed) {
  const tokens = tokensOf(lexed)
  const imports = [], exports = []
  const word = (i) => tokens[i]?.text
  function reference(i, start, names, reexportAll = false) {
    if (tokens[i]?.kind !== 'string') return
    const spec = literalValue(tokens[i])
    if (spec !== null) imports.push({ spec, names, reexportAll, ...lexed.site(tokens[start].start) })
  }
  for (let i = 0; i < tokens.length; i += 1) {
    const keyword = word(i)
    if (Object.hasOwn(CLOSE, keyword)) {
      const end = matchingToken(tokens, i)
      if (end >= 0) i = end
      continue
    }
    if ((keyword !== 'import' && keyword !== 'export') || ['.', '?.'].includes(word(i - 1))) continue
    let j = i + 1
    const names = []
    if (keyword === 'import') {
      if (tokens[j]?.kind === 'string') { reference(j, i, names); continue }
      if (tokens[j]?.kind === 'word') { names.push('default'); j += 1; if (word(j) === ',') j += 1 }
      if (word(j) === '*' && word(j + 1) === 'as') j += 3
      if (word(j) === '{') {
        const end = matchingToken(tokens, j)
        if (end < 0) continue
        names.push(...namedSpecifiers(tokens, j, end).map(name => name.original))
        j = end + 1
      }
      if (word(j) === 'from') reference(j + 1, i, names)
      continue
    }
    if (word(j) === 'default') names.push('default')
    else if (word(j) === '*') {
      const alias = word(j + 1) === 'as' ? tokenName(tokens[j + 2]) : null
      const from = alias === null ? j + 1 : j + 3
      names.push(alias)
      if (word(from) === 'from') reference(from + 1, i, [], true)
    } else if (word(j) === '{') {
      const end = matchingToken(tokens, j)
      if (end < 0) continue
      const pairs = namedSpecifiers(tokens, j, end)
      names.push(...pairs.map(name => name.as))
      if (word(end + 1) === 'from') reference(end + 2, i, pairs.map(name => name.original))
    } else {
      if (word(j) === 'async' && word(j + 1) === 'function') j += 1
      if (word(j) === 'function' || word(j) === 'class') {
        const name = tokenName(tokens[j + (word(j + 1) === '*' ? 2 : 1)])
        if (name !== null) names.push(name)
      } else if (['let', 'const', 'var'].includes(word(j))) {
        j += 1
        do {
          j = bindingNames(tokens, j, names, lexed)
          if (word(j) === '=') j = expressionEnd(tokens, j + 1, lexed, true)
          if (word(j) !== ',') break
          j += 1
        } while (j < tokens.length)
      }
    }
    for (const name of names) exports.push({ name, ...lexed.site(tokens[i].start) })
  }
  // 仍采集具有静态字符串说明符的动态调用（含普通嵌套表达式）。
  for (const hit of lexed.code.matchAll(/(?<![\w$.])import\s*\(/g)) {
    if (lexed.code.slice(0, hit.index).trimEnd().endsWith('.')) continue
    const token = nextLiteral(lexed, hit.index + hit[0].length)
    if (token?.kind !== 'string' || !/^\s*[,)]/.test(lexed.code.slice(token.end))) continue
    const spec = literalValue(token)
    if (spec !== null) imports.push({ spec, names: [], reexportAll: false, ...lexed.site(hit.index) })
  }
  return { imports, exports }
}

function r7HostFileOf(file, spec) {
  if (!spec.startsWith('./') && !spec.startsWith('../')) return ''
  const candidate = posix.join(posix.dirname(file), spec)
  return isHostScoped(candidate) ? candidate : ''
}

function r7FactsOf(r7Imports) {
  return r7Imports.flatMap(item => item.names.map(name => item.hostFile + ':' + name))
}

function scanOne(file, text, eventPolicy, allowedMarks) {
  const lexed = lexSource(text)
  const codeText = lexed.code
  const { imports: references, exports: declared } = moduleRecords(lexed)
  const hostScoped = isHostScoped(file)
  const imports = references.filter(item => !item.spec.startsWith('.') && !item.spec.startsWith('node:'))
  const createRequires = Array.from(codeText.matchAll(/(?<![\w$])createRequire(?![\w$])/g), hit => lexed.site(hit.index))
  const r3Hits = [], r4Hits = [], r6Hits = [], bypassHits = [], fsCalls = [], pathContextHits = []
  for (const token of lexed.literals.values()) {
    const event = token.raw
    if (event != null && eventPolicy.events.includes(event) && !eventPolicy.excludedHooks.includes(event)) {
      r4Hits.push({ event, ...lexed.site(token.start) })
    }
  }
  const codeLines = codeText.split(/\r?\n/)
  const rawLines = lexed.source.split(/\r?\n/)
  for (const [index, code] of codeLines.entries()) {
    const line = index + 1, raw = rawLines[index].trim()
    for (const rule of R3_RULES) {
      for (const hit of code.matchAll(rule.re)) r3Hits.push({ key: rule.key, label: rule.label, line, text: raw })
    }
    for (const shape of R6_FORMS) {
      for (const hit of code.matchAll(shape.re)) r6Hits.push({ form: shape.form, line, text: raw })
    }
  }
  if (!hostScoped) {
    for (const item of references) {
      if (item.spec === 'node:os') bypassHits.push({ kind: 'specifier', value: item.spec, line: item.line, text: item.text })
    }
    for (const hit of codeText.matchAll(ENV_DOT_RE)) {
      if (hit[1].startsWith('DSH_')) bypassHits.push({ kind: 'env', value: hit[1], ...lexed.site(hit.index) })
    }
    for (const hit of codeText.matchAll(ENV_BRACKET_RE)) {
      const token = nextLiteral(lexed, hit.index + hit[0].length)
      const value = literalValue(token)
      if (value?.startsWith('DSH_') && /^\s*\]/.test(codeText.slice(token.end))) bypassHits.push({ kind: 'env', value, ...lexed.site(hit.index) })
    }
    for (const hit of codeText.matchAll(HOST_IDENTIFIER_RE)) bypassHits.push({ kind: 'identifier', value: hit[1], ...lexed.site(hit.index) })
    for (const hit of codeText.matchAll(FS_CALL_RE)) {
      const start = hit.index + hit[0].length
      const { end, complete } = firstArgRange(codeText, start)
      const shape = classifyPathArg(lexed.source.slice(start, end), complete)
      fsCalls.push({ method: hit[1], argForm: shape.form, argText: codeText.slice(start, end).trim(), callee: shape.callee, ...lexed.site(hit.index) })
    }
    for (const hit of codeText.matchAll(PATH_CONTEXT_LITERAL_RE)) {
      const start = hit.index + hit[0].length - 1
      const { end } = braceRangeOf(codeText, start)
      const part = tokensOf(lexSource(lexed.source.slice(start, end)))
      // 只比较当前对象层级的属性键与简写键，不把嵌套值或说明文字当成属性。
      for (let i = 1, key = true; i < part.length - 1; i += 1) {
        const token = part[i]
        if (key && PATH_CONTEXT_KEYS.includes(tokenName(token))) { pathContextHits.push(lexed.site(hit.index)); break }
        key = token.text === ','
        if (Object.hasOwn(CLOSE, token.text)) { const close = matchingToken(part, i); if (close >= 0) i = close }
      }
    }
  }
  const r7Imports = hostScoped ? [] : references.flatMap(item => {
    const hostFile = r7HostFileOf(file, item.spec)
    return hostFile === '' ? [] : [{ ...item, hostFile }]
  })
  const hostExports = hostScoped ? declared : []
  const marks = Array.isArray(allowedMarks?.[file]) ? allowedMarks[file] : []
  const ctxSites = hostScoped ? [] : collectCtxSites(codeText, marks).map(site => ({ ...site, text: rawLines[site.line - 1]?.trim() ?? '' }))
  return { file, imports, createRequires, r3Hits, ctxSites, r4Hits, r6Hits, r7Imports, hostExports, bypassHits, fsCalls, pathContextHits }
}

function multisetDiff(actual, expected) {
  const pool = expected.slice()
  const extra = []
  for (const item of actual) {
    const at = pool.indexOf(item)
    if (at >= 0) pool.splice(at, 1)
    else extra.push(item)
  }
  return { extra, missing: pool }
}

function checkR1(scanned, baseline) {
  const failures = []
  const whitelist = baseline.R1.whitelist
  const expectedFiles = Object.keys(whitelist)
  for (const entry of scanned.values()) {
    if (isHostScoped(entry.file)) continue
    const expected = expectedFiles.indexOf(entry.file) >= 0 ? whitelist[entry.file].slice() : []
    const diff = multisetDiff(entry.imports.map((item) => item.spec), expected)
    // 两条判据（包级 allowedPackages 与文件级 whitelist 多重集）都保留，各自独立成立，只在报红层面去重：
    // 同一条 import 若已由文件级 diff.extra 判红，包级循环就不再重复报「外部包未在 R1 登记表登记」，避免一处违规两行报错。
    const extraSpecs = new Set(diff.extra)
    for (const item of entry.imports) {
      if (baseline.R1.allowedPackages.indexOf(item.spec) < 0 && !extraSpecs.has(item.spec)) {
        failures.push(failureOf('R1', entry.file, item.line, '外部包未在 R1 登记表登记：' + item.spec, item.text))
      }
    }
    for (const spec of diff.extra) {
      const hit = entry.imports.find((item) => item.spec === spec)
      failures.push(failureOf('R1', entry.file, hit === undefined ? 0 : hit.line, '非白名单宿主包静态 import：' + spec, hit === undefined ? '' : hit.text))
    }
    for (const spec of diff.missing) {
      failures.push(failureOf('R1', entry.file, 0, '基线宿主包静态 import 缺失：' + spec, ''))
    }
  }
  for (const file of expectedFiles) {
    if (!scanned.has(file)) failures.push(failureOf('R1', file, 0, '基线白名单文件未出现在扫描范围（index.js + lib/**/*.js）', ''))
  }
  return failures
}

function checkR2(scanned, baseline) {
  const failures = []
  const whitelist = baseline.R2.whitelist
  for (const entry of scanned.values()) {
    if (isHostScoped(entry.file)) continue
    const count = entry.createRequires.length
    const listed = Object.prototype.hasOwnProperty.call(whitelist, entry.file)
    const expected = listed ? whitelist[entry.file] : 0
    if (count === expected) continue
    if (expected === 0) {
      for (const hit of entry.createRequires) {
        failures.push(failureOf('R2', entry.file, hit.line, '非白名单 createRequire 命中（基线 0）', hit.text))
      }
      continue
    }
    const first = entry.createRequires.length > 0 ? entry.createRequires[0] : { line: 0, text: '' }
    failures.push(failureOf('R2', entry.file, first.line, 'createRequire 计数 ' + count + ' 与基线 ' + expected + ' 不符', first.text))
  }
  for (const file of Object.keys(whitelist)) {
    if (!scanned.has(file)) failures.push(failureOf('R2', file, 0, '基线白名单文件未出现在扫描范围', ''))
  }
  return failures
}

// R3（位置白名单口径）：ctx 侧逐站点判位置 —— 文件未在 allowedCtx 登记却有站点，或站点位置不在该文件的登记表里，一律判红并报出具体 position。
// inject 侧仍按计数判定（文件 whitelist 第二分量 + total.inject）；total.ctx 的合计比对随 ctx 计数口径一并删除。
// lib/host 前缀仍整块免检（合法耦合目录，lib/host 下有大量裸 ctx）；r3Hits 仍由 scanOne 采集，checkR5 与自测「R3/R5」依赖它。
function checkR3(scanned, baseline) {
  const failures = []
  const whitelist = baseline.R3.whitelist
  const allowedCtx = baseline.R3.allowedCtx === null || typeof baseline.R3.allowedCtx !== 'object' ? {} : baseline.R3.allowedCtx
  let injectTotal = 0
  for (const entry of scanned.values()) {
    if (isHostScoped(entry.file)) continue
    const injectCount = entry.r3Hits.filter((hit) => hit.key === 'inject').length
    injectTotal += injectCount
    const listed = Object.prototype.hasOwnProperty.call(allowedCtx, entry.file)
    const marks = listed && Array.isArray(allowedCtx[entry.file]) ? allowedCtx[entry.file] : []
    for (const site of entry.ctxSites) {
      if (!listed) {
        failures.push(failureOf('R3', entry.file, site.line, '非白名单文件出现 ctx 命中（基线 0）：位置 ' + site.position, site.text))
        continue
      }
      if (marks.indexOf(site.position) < 0) {
        const registered = marks.length === 0 ? '无' : marks.join('／')
        failures.push(failureOf('R3', entry.file, site.line, 'ctx 出现在未登记位置：' + site.position + '（该文件已登记位置 ' + registered + '）', site.text))
      }
    }
    const expectedInject = Object.prototype.hasOwnProperty.call(whitelist, entry.file) ? whitelist[entry.file][1] : 0
    if (injectCount !== expectedInject) {
      const first = entry.r3Hits.filter((hit) => hit.key === 'inject')[0]
      failures.push(failureOf('R3', entry.file, first === undefined ? 0 : first.line, 'inject 计数 ' + injectCount + ' 与基线 ' + expectedInject + ' 不符', first === undefined ? '' : first.text))
    }
  }
  for (const file of Object.keys(whitelist)) {
    if (!scanned.has(file)) failures.push(failureOf('R3', file, 0, '基线白名单文件未出现在扫描范围', ''))
  }
  if (injectTotal !== baseline.R3.total.inject) {
    failures.push(failureOf('R3', '（全部文件合计）', 0, 'inject 合计 ' + injectTotal + '，基线 ' + baseline.R3.total.inject, ''))
  }
  return failures
}

function checkR4(scanned, baseline) {
  const failures = []
  const whitelist = baseline.R4.whitelist
  for (const entry of scanned.values()) {
    if (isHostScoped(entry.file)) continue
    const listed = Object.prototype.hasOwnProperty.call(whitelist, entry.file)
    if (!listed) {
      for (const hit of entry.r4Hits) {
        failures.push(failureOf('R4', entry.file, hit.line, '非白名单文件出现宿主事件字面量 ' + hit.event + '（基线 0）', hit.text))
      }
      continue
    }
    const expected = whitelist[entry.file]
    for (const event of Object.keys(expected)) {
      const count = entry.r4Hits.filter((hit) => hit.event === event).length
      if (count === expected[event]) continue
      const first = entry.r4Hits.find((hit) => hit.event === event)
      failures.push(failureOf('R4', entry.file, first === undefined ? 0 : first.line, '事件字面量 ' + event + ' 计数 ' + count + '，基线 ' + expected[event], first === undefined ? '' : first.text))
    }
    for (const hit of entry.r4Hits) {
      if (Object.prototype.hasOwnProperty.call(expected, hit.event)) continue
      failures.push(failureOf('R4', entry.file, hit.line, '白名单文件出现未登记事件字面量 ' + hit.event, hit.text))
    }
  }
  for (const file of Object.keys(whitelist)) {
    if (!scanned.has(file)) failures.push(failureOf('R4', file, 0, '基线白名单文件未出现在扫描范围', ''))
  }
  return failures
}

function checkR5(scanned, baseline) {
  const failures = []
  for (const file of baseline.R5.zeroTouchFiles) {
    const entry = scanned.get(file)
    if (entry === undefined) {
      failures.push(failureOf('R5', file, 0, '零触点基线文件未出现在扫描范围', ''))
      continue
    }
    for (const hit of entry.imports) failures.push(failureOf('R5', file, hit.line, '零触点文件出现 R1 宿主包 import：' + hit.spec, hit.text))
    for (const hit of entry.createRequires) failures.push(failureOf('R5', file, hit.line, '零触点文件出现 R2 createRequire 命中', hit.text))
    for (const hit of entry.r3Hits) failures.push(failureOf('R5', file, hit.line, '零触点文件出现 R3 ' + hit.label + ' 命中', hit.text))
    for (const hit of entry.r4Hits) failures.push(failureOf('R5', file, hit.line, '零触点文件出现 R4 事件字面量 ' + hit.event, hit.text))
  }
  return failures
}

// 发布侧登记与导入侧许可分别核对；陈旧的文件事实也必须显式可见。
function staleFileFacts(scanned, facts, rule, field) {
  return Object.keys(facts).filter(file => !scanned.has(file) && facts[file].length > 0).sort()
    .map(file => failureOf(rule, file, 0, field + ' 观测基线文件不在扫描范围，需重跑 --update', ''))
}

function checkR7(scanned, baseline) {
  const { allowedExports: allowed, internalOnlyFiles, imports: facts = {} } = baseline.R7
  const internal = new Set(internalOnlyFiles)
  const failures = staleFileFacts(scanned, facts, 'R7', 'R7.imports')
  for (const entry of scanned.values()) {
    if (isHostScoped(entry.file)) continue
    for (const item of entry.r7Imports) {
      if (internal.has(item.hostFile)) {
        failures.push(failureOf('R7', entry.file, item.line, '内部独占模块不得从非宿主引用：' + item.hostFile, item.text))
        continue
      }
      if (item.reexportAll) {
        failures.push(failureOf('R7', entry.file, item.line, 'lib/host 整模块再导出不可登记（export * from ' + item.hostFile + '）：lib/host 未登记导出导入', item.text))
        continue
      }
      const names = allowed[item.hostFile]
      if (names === undefined) {
        failures.push(failureOf('R7', entry.file, item.line, 'lib/host 未登记导出导入：' + item.hostFile + '（该 lib/host 文件整文件未登记）', item.text))
        continue
      }
      for (const name of item.names) {
        if (names.indexOf(name) < 0) failures.push(failureOf('R7', entry.file, item.line, 'lib/host 未登记导出导入：' + item.hostFile + ':' + name, item.text))
      }
    }
    // 文件级多重集只判 missing（源码已无此导入＝观测基线过期，需重跑 --update）；
    // extra 不判红：新增导入只要命中 allowedExports 名称登记表即合法，已由上面的逐名检查覆盖。
    const expected = facts[entry.file] === undefined ? [] : facts[entry.file]
    const drift = multisetDiff(r7FactsOf(entry.r7Imports), expected)
    for (const key of drift.missing) failures.push(failureOf('R7', entry.file, 0, 'R7.imports 观测基线已过期（源码已无此导入，需重跑 --update）：' + key, ''))
  }
  const files = new Set([...Object.keys(allowed), ...internal])
  for (const entry of scanned.values()) if (entry.hostExports.length > 0) files.add(entry.file)
  for (const file of files) {
    const entry = scanned.get(file)
    const expected = allowed[file] ?? []
    if (!entry) {
      failures.push(failureOf('R7', file, 0, '登记的宿主文件不在扫描范围，需人工复核', ''))
      continue
    }
    if (internal.has(file) && !Object.hasOwn(allowed, file)) failures.push(failureOf('R7', file, 0, '内部独占模块缺少导出登记', ''))
    const declared = entry.hostExports.filter(item => item.name !== null)
    for (const item of entry.hostExports) {
      if (item.name === null) failures.push(failureOf('R7', file, item.line, '整组再导出无法逐名登记', item.text))
    }
    const { extra, missing } = multisetDiff(declared.map(item => item.name), expected)
    for (const name of extra) {
      const hit = declared.find(item => item.name === name)
      failures.push(failureOf('R7', file, hit.line, 'lib/host 新增未登记导出：' + file + ':' + name, hit.text))
    }
    for (const name of missing) failures.push(failureOf('R7', file, 0, '登记导出已从源码删除，需人工清理登记表：' + file + ':' + name, ''))
  }
  return failures
}

// R6：exec 形状直读。豁免两条 —— lib/host/ 前缀（合法耦合目录）与策略清单 R6.allowedFiles（人的决定）。
function checkR6(scanned, baseline) {
  const failures = []
  const allowed = baseline.R6.allowedFiles
  // 空清单不得渲染成「只允许  与 lib/host 前缀接触」（双空格）：无登记项时整体写「仅 lib/host 前缀」，有则逐个列出后再接前缀。
  const allowedText = allowed.length === 0 ? '仅 lib/host 前缀' : allowed.join('、') + ' 与 lib/host 前缀'
  for (const entry of scanned.values()) {
    if (isHostScoped(entry.file)) continue
    if (allowed.indexOf(entry.file) >= 0) continue
    for (const hit of entry.r6Hits) {
      failures.push(failureOf('R6', entry.file, hit.line, 'exec 对象接触（' + hit.form + ' 形态）（exec 对象只允许 ' + allowedText + ' 接触，其余一律经 toolExecutionOf(exec) 取 DTO）', hit.text))
    }
  }
  return failures
}

// R8：宿主事实旁路守卫。三条判据都跑在非 host 文件上（lib/host/ 前缀免检，与 R1/R2/R3/R4/R6/R7 同口径）：
// node:os 说明符导入（OS 事实）、DSH_ 前缀环境变量直读（环境事实）、宿主根标识符裸引用（根事实）。
// 策略型三清单只能人工评审后手改；观测型 facts 只判 missing（源码已无此命中＝观测基线过期，需重跑 --update），extra 不判红。
function checkR8(scanned, baseline) {
  const failures = []
  const forbiddenSpecifiers = baseline.R8.forbiddenSpecifiers
  const forbiddenIdentifiers = baseline.R8.forbiddenIdentifiers
  const allowedEnvReads = baseline.R8.allowedEnvReads === undefined ? {} : baseline.R8.allowedEnvReads
  const facts = baseline.R8.facts === undefined ? {} : baseline.R8.facts
  for (const entry of scanned.values()) {
    if (isHostScoped(entry.file)) continue
    const envAllowed = allowedEnvReads[entry.file] === undefined ? [] : allowedEnvReads[entry.file]
    for (const hit of entry.bypassHits) {
      if (hit.kind === 'specifier' && forbiddenSpecifiers.indexOf(hit.value) >= 0) {
        failures.push(failureOf('R8', entry.file, hit.line, '宿主事实旁路：直接导入 ' + hit.value + '（OS 事实只允许经 lib/host 取）', hit.text))
        continue
      }
      if (hit.kind === 'env' && envAllowed.indexOf(hit.value) < 0) {
        failures.push(failureOf('R8', entry.file, hit.line, '宿主事实旁路：直读环境变量 ' + hit.value + '（未在 R8.allowedEnvReads 登记，环境事实只允许经 lib/host 取）', hit.text))
        continue
      }
      if (hit.kind === 'identifier' && forbiddenIdentifiers.indexOf(hit.value) >= 0) {
        failures.push(failureOf('R8', entry.file, hit.line, '宿主事实旁路：裸引用宿主根标识符 ' + hit.value + '（宿主根事实只允许经 lib/host 取）', hit.text))
      }
    }
    // 文件级多重集只判 missing：新增命中只要过上面三条判据即合法，已由逐条检查覆盖。
    const expected = facts[entry.file] === undefined ? [] : facts[entry.file]
    const drift = multisetDiff(entry.bypassHits.map((hit) => hit.kind + ':' + hit.value), expected)
    for (const key of drift.missing) failures.push(failureOf('R8', entry.file, 0, 'R8.facts 观测基线已过期，需重跑 --update：' + key, ''))
  }
  return failures.concat(staleFileFacts(scanned, facts, 'R8', 'R8.facts'))
}

// R9：路径授权链守卫。非 host 文件的 fs 调用按第一实参形态判：fd 位方法豁免 → member 放过 →
// call 形态取 callee 名（登记进 allowedCallees 才放过）→ variable 形态按变量名查 allowedPathArgs →
// literal 与 computed（当场构造：join/拼接等）一律判红。pathContext 对象字面量每条判红。
// 观测型 callFacts 只判 missing，extra 不判红。
function checkR9(scanned, baseline) {
  const failures = []
  const fdPositionMethods = baseline.R9.fdPositionMethods
  const allowedPathArgs = baseline.R9.allowedPathArgs === undefined ? {} : baseline.R9.allowedPathArgs
  const allowedCallees = baseline.R9.allowedCallees === undefined ? {} : baseline.R9.allowedCallees
  const callFacts = baseline.R9.callFacts === undefined ? {} : baseline.R9.callFacts
  for (const entry of scanned.values()) {
    if (isHostScoped(entry.file)) continue
    const argAllowed = allowedPathArgs[entry.file] === undefined ? [] : allowedPathArgs[entry.file]
    const calleeAllowed = allowedCallees[entry.file] === undefined ? [] : allowedCallees[entry.file]
    for (const hit of entry.fsCalls) {
      if (fdPositionMethods.indexOf(hit.method) >= 0) continue
      if (hit.argForm === 'member') continue
      if (hit.argForm === 'call') {
        if (calleeAllowed.indexOf(hit.callee) >= 0) continue
        failures.push(failureOf('R9', entry.file, hit.line, 'fs 路径实参来自未登记 callee ' + hit.callee + '()：' + hit.method + '（授权函数产物必须登记进 R9.allowedCallees 才能作路径实参）', hit.text))
        continue
      }
      if (hit.argForm === 'variable') {
        if (argAllowed.indexOf(hit.argText) >= 0) continue
        failures.push(failureOf('R9', entry.file, hit.line, 'fs 路径实参是未登记变量 ' + hit.argText + '：' + hit.method + '（变量名必须登记进 R9.allowedPathArgs）', hit.text))
        continue
      }
      failures.push(failureOf('R9', entry.file, hit.line, 'fs 路径实参是' + (hit.argForm === 'literal' ? '字面量' : '当场构造表达式（computed）') + '：' + hit.method + '（路径必须来自授权函数产物或登记变量）', hit.text))
    }
    for (const hit of entry.pathContextHits) {
      failures.push(failureOf('R9', entry.file, hit.line, 'pathContext 对象字面量构造：含 workspaceRoot／hostDataRoot／hostCapabilities／additionalWorkspaceRoots 键的 pathContext 只能经 lib/host 的 pathContextFor( 取，不得当场构造', hit.text))
    }
    const expected = callFacts[entry.file] === undefined ? [] : callFacts[entry.file]
    const drift = multisetDiff(entry.fsCalls.map((hit) => hit.method + '/' + hit.argForm), expected)
    for (const key of drift.missing) failures.push(failureOf('R9', entry.file, 0, 'R9.callFacts 观测基线已过期，需重跑 --update：' + key, ''))
  }
  return failures.concat(staleFileFacts(scanned, callFacts, 'R9', 'R9.callFacts'))
}

// 纯函数：入参是可注入的 [路径, 文本] 列表（路径用 / 分隔、相对仓库根）与可注入基线；不做 IO、不读环境、不写盘。
// 基线默认真实 BASELINE；自测显式传合成基线，自测结果因此与真实基线数值完全无关。
function analyze(sources, baseline = BASELINE) {
  const scanned = scanSources(sources, baseline)
  const rules = [
    { id: 'R1', title: '宿主包静态 import 白名单', failures: checkR1(scanned, baseline) },
    { id: 'R2', title: 'createRequire 白名单', failures: checkR2(scanned, baseline) },
    { id: 'R3', title: '宿主读取点位置白名单', failures: checkR3(scanned, baseline) },
    { id: 'R4', title: '宿主事件字面量基线', failures: checkR4(scanned, baseline) },
    { id: 'R5', title: '零触点文件', failures: checkR5(scanned, baseline) },
    { id: 'R6', title: 'exec 形状直读守卫', failures: checkR6(scanned, baseline) },
    { id: 'R7', title: 'lib/host 导出封闭白名单', failures: checkR7(scanned, baseline) },
    { id: 'R8', title: '宿主事实旁路守卫', failures: checkR8(scanned, baseline) },
    { id: 'R9', title: '路径授权链守卫', failures: checkR9(scanned, baseline) },
  ]
  const checks = rules.map((rule) => ({ id: rule.id, title: rule.title, ok: rule.failures.length === 0, failures: rule.failures }))
  return { rules: rules.map((rule) => rule.id), scanned: scanned.size, checks }
}

function collectSources(root) {
  const sources = [['index.js', readFileSync(join(root, 'index.js'), 'utf8')]]
  const stack = [{ rel: 'lib', abs: join(root, 'lib') }]
  while (stack.length > 0) {
    const current = stack.pop()
    for (const entry of readdirSync(current.abs, { withFileTypes: true })) {
      const rel = current.rel + '/' + entry.name
      const abs = join(current.abs, entry.name)
      if (entry.isDirectory()) {
        stack.push({ rel, abs })
        continue
      }
      if (!entry.name.endsWith('.js')) continue
      sources.push([rel, readFileSync(abs, 'utf8')])
    }
  }
  sources.sort((left, right) => (left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0))
  return sources
}

// 内置合成夹具：正例世界 + 逐规则反例（全部为合成文本，不使用真实源码作期望）。
// R3 正例必须覆盖三类登记位置：apply 与 createHostPort 的第一实参位、createClientHost 的函数体内（body:createClientHost），
// 因此生成的是带函数骨架的合法 JS 片段（花括号闭合）：ctx 控制函数体内的成员访问条数，inject 控制 inject 声明行数。
function r3Lines(ctx, inject) {
  const lines = []
  lines.push('export function apply(ctx, config) {')
  lines.push('  const host = createHostPort(ctx)')
  lines.push('  return host')
  lines.push('}')
  lines.push('function createClientHost(ctx) {')
  lines.push('  const port = {}')
  for (let index = 0; index < ctx; index += 1) {
    const form = index % 3
    if (form === 0) lines.push("  port.read" + index + " = function () { return ctx.get('k" + index + "') }")
    else if (form === 1) lines.push("  port.on" + index + " = function () { return ctx.on('hook" + index + "') }")
    else lines.push('  port.slot' + index + ' = function () { return ctx.slots.entries() }')
  }
  lines.push('  return Object.freeze(port)')
  lines.push('}')
  for (let index = 0; index < inject; index += 1) lines.push("export const inject = ['svc" + index + "']")
  return lines
}

// 自测合成基线（与真实 BASELINE 完全独立：包名、事件名、二元组数值、零触点清单全是合成值）。
// 自测基线独立于真实基线，--update 不影响自测：真实基线任意观测型数值变动都不会让自测变红；
// 反向也成立——改这里不会动真实基线。新增真实边界请改 BASELINE 与代码，不要改这里。
function selfTestBaseline() {
  return {
    R1: {
      allowedPackages: ['@deepseek-ai/synth-host-a', '@deepseek-ai/synth-host-b'],
      whitelist: {
        'index.js': ['@deepseek-ai/synth-host-a', '@deepseek-ai/synth-host-b'],
        'lib/synth-route.js': ['@deepseek-ai/synth-host-a'],
      },
    },
    R2: { whitelist: { 'lib/synth-require.js': 2 } },
    R3: {
      // 位置白名单口径：ctx 侧登记合法位置标记，与 r3Lines 生成的骨架一一对应（whitelist 第一分量不参与判定，保留 0 表示不声明计数）。
      allowedCtx: {
        'index.js': ['apply', 'createHostPort', 'createClientHost', 'body:createClientHost'],
        'lib/synth-settings.js': ['apply', 'createHostPort', 'createClientHost', 'body:createClientHost'],
      },
      whitelist: {
        'index.js': [0, 1],
        'lib/synth-settings.js': [0, 1],
      },
      // ctx 合计已不参与判定，故只保留 inject 合计（＝两文件各 1 条 inject 声明）。
      total: { inject: 2 },
    },
    R4: {
      // 事件清单里故意放一个同时列入 excludedHooks 的 token：验证「排除项优先于事件清单」。
      events: ['synth/event-a', 'synth/event-b', 'synth-hook/excluded'],
      excludedHooks: ['synth-hook/excluded'],
      whitelist: { 'index.js': { 'synth/event-a': 2, 'synth/event-b': 1 } },
    },
    R5: {
      zeroTouchFiles: [
        'lib/synth-zero-r1.js',
        'lib/synth-zero-r2.js',
        'lib/synth-zero-r3.js',
        'lib/synth-zero-r4.js',
        'lib/synth-zero-missing.js',
      ],
    },
    R6: {
      // 合成策略清单：真实规则＝仅宿主适配层允许；自测同时验证「lib/host/ 前缀免检」与「策略清单豁免」两条。
      allowedFiles: ['lib/host/synth-exec.js', 'lib/synth-exec-allowed.js'],
    },
    R7: {
      internalOnlyFiles: ['lib/host/synth-internal.js'],
      allowedExports: { 'lib/host/synth-tools.js': ['synthAlpha', 'synthBeta'], 'lib/host/synth-internal.js': ['synthInternal'] },
      imports: { 'lib/synth-host-import-ok.js': ['lib/host/synth-tools.js:synthAlpha'] },
    },
    R8: {
      // 合成基线四字段齐备（缺任一字段 checkR8 读 undefined 抛异常，整组自测会记「analyze 抛出异常」的红）。
      forbiddenSpecifiers: ['node:os'],
      forbiddenIdentifiers: ['dshHomePath', 'dshDataRoot'],
      allowedEnvReads: {},
      facts: {},
    },
    R9: {
      // 合成基线四字段齐备；fdPositionMethods 与真实 BASELINE.R9.fdPositionMethods 逐项同值；allowedCallees 只登记 synthAuthorize。
      fdPositionMethods: ['closeSync', 'fchmodSync', 'fchownSync', 'fdatasyncSync', 'fstatSync', 'fsyncSync', 'ftruncateSync', 'futimesSync', 'readSync', 'writeSync'],
      allowedPathArgs: {},
      allowedCallees: { 'lib/synth-zero-r9-ok.js': ['synthAuthorize'] },
      callFacts: {},
    },
  }
}

// 世界与自测基线同源：下面所有二元组/事件名/包名都是合成值（取自 selfTestBaseline），
// 自测基线独立于真实基线，--update 不影响自测。
function synthWorld() {
  const world = []
  const put = (file, lines) => world.push([file, lines.concat(['']).join('\n')])
  put('index.js', [
    "import { a } from '@deepseek-ai/synth-host-a'",
    "import { b } from '@deepseek-ai/synth-host-b'",
  ].concat(r3Lines(6, 1)).concat([
    "const seen = ['synth/event-a', 'synth/event-a', 'synth/event-b']",
  ]))
  put('lib/synth-route.js', [
    "import { a } from '@deepseek-ai/synth-host-a'",
    'export const pick = function () { return 1 }',
  ])
  put('lib/synth-require.js', [
    "import { createRequire } from 'node:module'",
    'const requireFromAnchor = createRequire(import.meta.url)',
  ])
  put('lib/synth-settings.js', r3Lines(3, 1))
  // R6 策略清单内的非宿主文件：exec 直读在清单内不报（与 lib/host/ 前缀免检是两条独立豁免）。
  put('lib/synth-exec-allowed.js', ['const allowedName = exec.name'])
  // R7 合成：宿主导出登记表里的文件 + 一个只导入登记导出的非宿主文件（合成世界全绿的前提）。
  put('lib/host/synth-tools.js', ['export const synthAlpha = 1', 'export const synthBeta = 2'])
  put('lib/host/synth-internal.js', ['export const synthInternal = 0'])
  put('lib/synth-host-import-ok.js', ["import { synthAlpha } from './host/synth-tools.js'"])
  for (const file of selfTestBaseline().R5.zeroTouchFiles) put(file, ['export const bound = "none"'])
  return world
}

function injectLines(sources, file, extraLines) {
  const copy = sources.map((entry) => [entry[0], entry[1]])
  const at = copy.findIndex((entry) => entry[0] === file)
  if (at < 0) {
    copy.push([file, extraLines.concat(['']).join('\n')])
    return copy
  }
  copy[at][1] = copy[at][1].split(/\r?\n/).concat(extraLines).join('\n')
  return copy
}

function removeFile(sources, file) {
  return sources.filter((entry) => entry[0] !== file)
}

function selfTestCases() {
  const base = synthWorld()
  const baseline = selfTestBaseline()
  const cases = [
    { name: '合成世界全绿（R1-R9 合成基线自洽）', sources: base, expect: [] },
    {
      name: '零触点文件注入 ctx.get( 判红（R3/R5）',
      sources: injectLines(base, 'lib/synth-zero-r3.js', ["const leak = ctx.get('svc')"]),
      expect: ['R3', 'R5'],
    },
    {
      name: '域逻辑文件新增宿主包 import 判红（R1/R5）',
      sources: injectLines(base, 'lib/synth-zero-r1.js', ["import { helper } from '@deepseek-ai/synth-tool-x'"]),
      expect: ['R1', 'R5'],
    },
    {
      name: 'R1 反例：域逻辑文件新增外部包 import 判红',
      sources: injectLines(base, 'lib/synth-zero-r1.js', ["import _ from 'lodash'"]),
      expect: ['R1', 'R5'],
    },
    {
      name: '域逻辑文件新增宿主事件字面量判红（R4/R5）',
      sources: injectLines(base, 'lib/synth-zero-r4.js', ["const EVENT_NAME = 'synth/event-a'"]),
      expect: ['R4', 'R5'],
    },
    {
      name: '域逻辑文件新增 createRequire 判红（R2/R5）',
      sources: injectLines(base, 'lib/synth-zero-r2.js', ['const extraRequire = createRequire(import.meta.url)']),
      expect: ['R2', 'R5'],
    },
    {
      name: 'R2 反例：PTC 呈现层旧式宿主包加载判红',
      sources: injectLines(base, 'lib/assembly-presentation.js', [
        "import { createRequire } from 'node:module'",
        "const sandboxModule = createRequire(installAnchor)('@deepseek-ai/dsh-sandbox')",
      ]),
      expect: ['R2'],
    },
    {
      name: 'R2 正例：lib/host 同形宿主包加载放行',
      sources: injectLines(base, 'lib/host/assembly.js', [
        "import { createRequire } from 'node:module'",
        "const sandboxModule = createRequire(installAnchor)('@deepseek-ai/dsh-sandbox')",
      ]),
      expect: [],
    },
    {
      name: 'lib/host/** 在 R1-R4 免检（宿主触点不报）',
      sources: injectLines(base, 'lib/host/probe.js', [
        "import { probe } from '@deepseek-ai/synth-probe'",
        "const hostRead = ctx.get('host')",
        "const hostEvent = 'synth/event-a'",
      ]),
      expect: [],
    },
    {
      name: '白名单文件计数漂移判红（R3）',
      sources: injectLines(base, 'index.js', ["const drift = ctx.get('extra')"]),
      expect: ['R3'],
    },
    {
      name: 'R3 反例：已登记文件出现未登记位置的 ctx 判红（位置白名单）',
      sources: injectLines(base, 'lib/synth-settings.js', ["const leak = ctx.get('x')"]),
      expect: ['R3'],
    },
    {
      name: 'R3 正例：对象键位置的 ctx（{ ctx: hostPort }）不产出站点',
      sources: injectLines(base, 'index.js', ['const diag = { ctx: hostPort }']),
      expect: [],
    },
    {
      name: 'R3 反例：已登记文件里展开 ctx（{ ...ctx }）照样判红（spread 不在可登记标记内）',
      sources: injectLines(base, 'lib/synth-settings.js', ['const alias = { ...ctx }']),
      expect: ['R3'],
    },
    {
      name: 'R3 正例：成员访问形态 box.ctx 不产出站点（token 前置断言的排除行为不变）',
      sources: injectLines(base, 'index.js', ['const boxed = box.ctx']),
      expect: [],
    },
    {
      name: '零触点基线文件缺失判红（R5）',
      sources: removeFile(base, 'lib/synth-zero-missing.js'),
      expect: ['R5'],
    },
    {
      name: 'R4 排除项不触发（排除项即使登记在 events 清单里也不计入）',
      sources: injectLines(base, 'lib/synth-hook-note.js', [
        "const HOOK = 'synth-hook/excluded'",
        "const NOT_EVENT = 'synth/not-listed'",
      ]),
      expect: [],
    },
    {
      name: 'R6 正例：lib/host/ 内 exec.<字段> 直读不报（宿主适配层免检）',
      sources: injectLines(base, 'lib/host/probe-exec.js', [
        'const name = exec.name',
        'const signal = exec.signal',
        'const args = exec[FIELDS.arguments]',
      ]),
      expect: [],
    },
    {
      name: 'R6 正例：策略清单内非宿主文件 exec.<字段> 直读不报（R6.allowedFiles 生效）',
      sources: injectLines(base, 'lib/synth-exec-allowed.js', ['const alsoName = exec.name']),
      expect: [],
    },
    {
      name: 'R6 反例：非宿主文件 exec 五形态接触判红',
      sources: injectLines(base, 'lib/synth-zero-exec.js', [
        'const deadline = exec.deadline',
        'const maybeName = exec?.name',
        'const computedName = exec["name"]',
        'const { name } = exec',
        'const spread = { ...exec }',
        'const keys = Object.keys(exec)',
      ]),
      expect: ['R6'],
    },
    {
      name: 'R6 反例：解构/展开/遍历形态判红',
      sources: injectLines(base, 'lib/synth-zero-exec-form.js', [
        'const { a: { b } } = exec',
        'const rest = [...exec]',
        'for (const k of exec) {}',
      ]),
      expect: ['R6'],
    },
    {
      name: 'R7 反例：非 host 文件导入未登记导出判红',
      sources: injectLines(base, 'lib/synth-zero-r7.js', ["import { synthGamma } from './host/synth-tools.js'"]),
      expect: ['R7'],
    },
    {
      name: 'R7 反例：lib/host 新增未登记导出判红',
      sources: injectLines(base, 'lib/host/synth-tools.js', ['export const synthGamma = 3']),
      expect: ['R7'],
    },
    {
      name: 'R6 注释里的 exec.<字段> 不报（行注释与块注释均剥离）',
      sources: injectLines(base, 'lib/synth-zero-comment.js', [
        '// exec.name 出现在行注释里，不算直读',
        '/* exec.signal 与 exec.arguments',
        '   exec.agent 都在块注释内 */',
        'const bound = "none"',
      ]),
      expect: [],
    },
    {
      name: 'R6 正例：RegExp.exec/literal.exec/box.exec 不算 exec 接触',
      sources: injectLines(base, 'lib/synth-zero-exec-call.js', [
        'const m = /ab/.exec(src)',
        'const n = literal.exec(text)',
        "const o = box.exec['name']",
      ]),
      expect: [],
    },
    {
      name: 'R6 字符串与模板串里的 exec.<字段> 不报',
      sources: injectLines(base, 'lib/synth-zero-string.js', [
        'const A = "exec.signal"',
        "const B = 'exec.name'",
        'const C = `exec.agent`',
        'const D = /[\'"]exec\\.parent/',
        'const E = "none"',
      ]),
      expect: [],
    },
    {
      name: 'R6 相邻标识符 execx.name 与 obj.exec.name 不算 exec 直读',
      sources: injectLines(base, 'lib/synth-zero-neighbour.js', [
        'const n = execx.name',
        'const m = box.exec.name',
      ]),
      expect: [],
    },
    {
      name: 'R8 反例：node:os 与 DSH_ env 与宿主根标识符三形态判红',
      sources: injectLines(base, 'lib/synth-zero-r8.js', ["import os from 'node:os'", 'const home = process.env.DSH_HOME', 'const root = dshHomePath']),
      expect: ['R8'],
    },
    {
      name: 'R8 正例：非 DSH_ 前缀 env 读取不报',
      sources: injectLines(base, 'lib/synth-zero-r8-ok.js', ['const env = process.env.PATH']),
      expect: [],
    },
    {
      name: 'R9 反例：当场构造路径、未登记 callee 调用与 pathContext 对象字面量判红',
      sources: injectLines(base, 'lib/synth-zero-r9.js', ["const data = readFileSync(join(base, 'x'), 'utf8')", 'const bad = readFileSync(evilHelper())', 'const pathContext = { workspaceRoot: root }']),
      expect: ['R9'],
    },
    {
      name: 'R9 正例：成员实参、登记 callee 与 fd 位方法不报',
      sources: injectLines(base, 'lib/synth-zero-r9-ok.js', ['const data = readFileSync(target.realPath)', "const ok = statSync(synthAuthorize('lib/x'))", 'closeSync(fd)']),
      expect: [],
    },
  ]
  return cases.map((item) => ({ name: item.name, sources: item.sources, baseline, expect: item.expect }))
}

function structuralCases() {
  const cases = []
 const sample = (name, actual, expected) => cases.push({ name, actual, expected })
  const facts = text => scanOne('lib/deep/synth.js', text, { events: ['synth/event'], excludedHooks: [] }, [])
  sample('R7 多行标准导入与真实相对位置', () => facts("import { synthAlpha as local }\nfrom /* note */\n '../host/synth-tools.js'").r7Imports.map(({ hostFile, names, line }) => [hostFile, names, line]), [['lib/host/synth-tools.js', ['synthAlpha'], 1]])
  sample('R7 命名导出、模式声明及默认声明', () => moduleRecords(lexSource('export const one = 1, { two } = obj; export { one as alias }; export default class Sample {}')).exports.map(x => x.name), ['one', 'two', 'alias', 'default'])
  sample('R7 普通生成器声明', () => moduleRecords(lexSource('export function* sample() {}')).exports.map(x => x.name), ['sample'])
  sample('R1/R2/R4 跳过注释与无关字符串', () => {
    const result = facts(["// import os from 'node:os'; createRequire(); 'synth/event'","const note = \"createRequire\"","const event = 'synth/event'"].join('\n'))
    return [result.imports.length, result.bypassHits.length, result.createRequires.length, result.r4Hits.map(x => x.line)]
  }, [0, 0, 0, [3]])
  sample('词法投影保留嵌套模板的普通表达式', () => {
    const text = 'const out = `label: ${format(`value: ${sample}`)}`'
    const view = lexSource(text)
    return [view.code.length === text.length, /format\s*\(/.test(view.code), /\bsample\b/.test(view.code), view.code.includes('label')]
  }, [true, true, true, false])
  const r6 = [
    ['member', 'const name = exec.name'],
    ['computed', 'const name = exec[name]'],
    ['destructure', 'const { name } = exec'],
    ['spread', 'const values = [...exec]'],
    ['iterate', 'const names = Object.keys(exec)'],
  ]
  for (const [form, source] of r6) sample('R6 独立采集 ' + form, () => facts('// first\n' + source).r6Hits.map(x => [x.form, x.line]), [[form, 2]])
  for (const [kind, source, value] of [
    ['specifier', "import os from 'node:os'", 'node:os'],
    ['env', 'const sample = process.env.DSH_SAMPLE', 'DSH_SAMPLE'],
    ['identifier', 'const sample = dshHomePath', 'dshHomePath'],
  ]) sample('R8 独立采集 ' + kind, () => facts(source).bypassHits.map(hit => [hit.kind, hit.value, hit.line]), [[kind, value, 1]])
  for (const [form, argument] of [['member', 'target.path'], ['variable', 'target'], ['call', 'synthAuthorize(item)'], ['literal', "'local'"], ['computed', 'item + suffix']]) {
    sample('R9 跨行首实参 ' + form, () => facts('readFileSync(\n  /* note */ ' + argument + ',\n  mode)')
      .fsCalls.map(hit => [hit.method, hit.argForm, hit.line]), [['readFileSync', form, 1]])
  }
  sample('R9 完整表达式的普通形态', () => ['synthAuthorize(item)', 'synthAuthorize(item) + suffix', 'target.path', ''].map(x => classifyPathArg(x, true).form), ['call', 'computed', 'member', 'computed'])
  sample('R9 fd 形态与 pathContext 键', () => {
    const result = facts('closeSync(fd); const pathContext = {\n  workspaceRoot: local\n}')
    return [result.fsCalls.map(hit => hit.method), result.pathContextHits.map(hit => hit.line)]
  }, [['closeSync'], [1]])
  function rejected(sources, baseline) {
    return analyze(sources, baseline).checks.flatMap(check => check.failures.map(hit => [check.id, hit.file, hit.line]))
  }
  sample('R7 新宿主文件的声明须登记', () => rejected(injectLines(synthWorld(), 'lib/host/synth-new.js', ['export const sample = 1']), selfTestBaseline()), [['R7', 'lib/host/synth-new.js', 1]])
  sample('R7 内部模块不对外', () => rejected(injectLines(synthWorld(), 'lib/synth-use.js', ["import { synthInternal } from './host/synth-internal.js'"]), selfTestBaseline()), [['R7', 'lib/synth-use.js', 1]])
  sample('R7–R9 陈旧观测文件键', () => {
    const baseline = selfTestBaseline()
    baseline.R7.imports['lib/gone-import.js'] = ['observation']
    baseline.R8.facts['lib/gone-env.js'] = ['observation']
    baseline.R9.callFacts['lib/gone-call.js'] = ['observation']
    return rejected(synthWorld(), baseline)
  }, [['R7', 'lib/gone-import.js', 0], ['R8', 'lib/gone-env.js', 0], ['R9', 'lib/gone-call.js', 0]])
  return cases
}

function runSelfTests() {
  const checks = selfTestCases().map(test => ({
    name: test.name, expected: test.expect.slice().sort(),
    actual: () => analyze(test.sources, test.baseline).checks.filter(check => !check.ok).map(check => check.id).sort(),
  })).concat(structuralCases())
  return checks.map(test => {
    let problem = ''
    try {
      const actual = test.actual()
      if (canonicalJson(actual) !== canonicalJson(test.expected)) problem = '期望 ' + canonicalJson(test.expected) + '，实际 ' + canonicalJson(actual)
    } catch (error) { problem = '检查抛错：' + messageOf(error) }
    return { name: '自测：' + test.name, ok: problem === '', failures: problem ? [failureOf('自测', test.name, 0, problem, '')] : [] }
  })
}

function formatFailure(item) {
  const location = item.line > 0 ? item.file + ':' + item.line : item.file
  const source = item.text === '' ? '' : '；原文：' + item.text
  return '- [规则 ' + item.rule + '] ' + location + ' ' + item.message + source
}

// ── B1-1 --update：只回写观测型基线字段 ────────────────────────────────────────────
// 纯函数：只从扫描事实推出观测型基线（不读 BASELINE 的策略型取值、不读环境、不写盘）。
function observeBaseline(scanned) {
  const r1 = {}
  const r2 = {}
  const r3 = {}
  const r3Total = { ctx: 0, inject: 0 }
  const r4 = {}
  const r7 = {}
  const r8 = {}
  const r9 = {}
  const files = Array.from(scanned.keys()).sort()
  for (const file of files) {
    if (isHostScoped(file)) continue
    const entry = scanned.get(file)
    const specs = entry.imports.map((item) => item.spec)
    if (specs.length > 0) r1[file] = specs
    if (entry.createRequires.length > 0) r2[file] = entry.createRequires.length
    const tuple = R3_KEYS.map((key) => entry.r3Hits.filter((hit) => hit.key === key).length)
    for (let index = 0; index < R3_KEYS.length; index += 1) r3Total[R3_KEYS[index]] += tuple[index]
    if (tuple.some((count) => count > 0)) r3[file] = tuple
    const events = {}
    for (const hit of entry.r4Hits) events[hit.event] = (events[hit.event] === undefined ? 0 : events[hit.event]) + 1
    if (Object.keys(events).length > 0) r4[file] = events
    const hostFacts = r7FactsOf(entry.r7Imports).sort()
    if (hostFacts.length > 0) r7[file] = hostFacts
    // R8／R9 观测事实：kind:value 与 method/argForm 多重集（值排序；空文件不计键）。
    const bypassFacts = entry.bypassHits.map((hit) => hit.kind + ':' + hit.value).sort()
    if (bypassFacts.length > 0) r8[file] = bypassFacts
    const callRecords = entry.fsCalls.map((hit) => hit.method + '/' + hit.argForm).sort()
    if (callRecords.length > 0) r9[file] = callRecords
  }
  return { R1: { whitelist: r1 }, R2: { whitelist: r2 }, R3: { whitelist: r3, total: r3Total }, R4: { whitelist: r4 }, R7: { imports: r7 }, R8: { facts: r8 }, R9: { callFacts: r9 } }
}

function quoteCode(value) {
  const text = String(value)
  return /[\u0000-\u001f\u2028\u2029'\\]/.test(text)
    ? JSON.stringify(text).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
    : "'" + text + "'"
}

// 观测型字段渲染器：每个字段一种规范排版，回写结果与人工维护时的写法一致。
function formatR1Whitelist(previous, observed) {
  const lines = ['    whitelist: {']
  for (const file of orderedKeys(previous, Object.keys(observed))) {
    const specs = orderedValues(previous[file] === undefined ? [] : previous[file], observed[file])
    lines.push('      ' + quoteCode(file) + ': [' + specs.map((spec) => quoteCode(spec)).join(', ') + '],')
  }
  lines.push('    },')
  return lines
}

function formatR2Whitelist(previous, observed) {
  const lines = ['    whitelist: {']
  for (const file of orderedKeys(previous, Object.keys(observed))) {
    lines.push('      ' + quoteCode(file) + ': ' + String(observed[file]) + ',')
  }
  lines.push('    },')
  return lines
}

function formatR3Whitelist(previous, observed) {
  const lines = ['    whitelist: {']
  for (const file of orderedKeys(previous, Object.keys(observed))) {
    lines.push('      ' + quoteCode(file) + ': [' + observed[file].join(', ') + '],')
  }
  lines.push('    },')
  return lines
}

function formatR3Total(previous, observed) {
  return ['    total: { ctx: ' + observed.ctx + ', inject: ' + observed.inject + ' },']
}

function formatR4Whitelist(previous, observed) {
  const lines = ['    whitelist: {']
  for (const file of orderedKeys(previous, Object.keys(observed))) {
    const previousEvents = previous[file] === undefined ? {} : previous[file]
    const counts = observed[file]
    const pairs = orderedKeys(previousEvents, Object.keys(counts)).map((event) => quoteCode(event) + ': ' + String(counts[event]))
    if (pairs.length <= 4) {
      lines.push('      ' + quoteCode(file) + ': { ' + pairs.join(', ') + ' },')
      continue
    }
    lines.push('      ' + quoteCode(file) + ': {')
    for (const pair of pairs) lines.push('        ' + pair + ',')
    lines.push('      },')
  }
  lines.push('    },')
  return lines
}

// R7.imports：文件键 → hostFile:name 多重集（排版与 R1 白名单同风格；值序沿用当前基线，新值按字典序追加）。
function formatR7Imports(previous, observed) {
  const lines = ['    imports: {']
  for (const file of orderedKeys(previous, Object.keys(observed))) {
    const facts = orderedValues(previous[file] === undefined ? [] : previous[file], observed[file] === undefined ? [] : observed[file])
    lines.push('      ' + quoteCode(file) + ': [' + facts.map((fact) => quoteCode(fact)).join(', ') + '],')
  }
  lines.push('    },')
  return lines
}

// R8.facts：文件键 → kind:value 多重集（排版与 R7.imports 同风格；值序沿用当前基线，新值按字典序追加）。
function formatR8Facts(previous, observed) {
  const lines = ['    facts: {']
  for (const file of orderedKeys(previous, Object.keys(observed))) {
    const facts = orderedValues(previous[file] === undefined ? [] : previous[file], observed[file] === undefined ? [] : observed[file])
    lines.push('      ' + quoteCode(file) + ': [' + facts.map((fact) => quoteCode(fact)).join(', ') + '],')
  }
  lines.push('    },')
  return lines
}

// R9.callFacts：文件键 → method/argForm 多重集（排版同上）。
function formatR9CallFacts(previous, observed) {
  const lines = ['    callFacts: {']
  for (const file of orderedKeys(previous, Object.keys(observed))) {
    const calls = orderedValues(previous[file] === undefined ? [] : previous[file], observed[file] === undefined ? [] : observed[file])
    lines.push('      ' + quoteCode(file) + ': [' + calls.map((call) => quoteCode(call)).join(', ') + '],')
  }
  lines.push('    },')
  return lines
}

const OBSERVED_RENDERERS = {
  'R1.whitelist': formatR1Whitelist,
  'R2.whitelist': formatR2Whitelist,
  'R3.whitelist': formatR3Whitelist,
  'R3.total': formatR3Total,
  'R4.whitelist': formatR4Whitelist,
  'R7.imports': formatR7Imports,
  'R8.facts': formatR8Facts,
  'R9.callFacts': formatR9CallFacts,
}

// 在 BASELINE 源码中定位某字段占据的行区间（含端点）；返回 null 表示源码结构已漂移。
function fieldSpan(lines, section, field) {
  const sectionTag = '  ' + section + ': {'
  let sectionStart = -1
  for (let index = 0; index < lines.length; index += 1) {
    if (lines[index] === sectionTag) {
      sectionStart = index
      break
    }
  }
  if (sectionStart < 0) return null
  for (let index = sectionStart + 1; index < lines.length; index += 1) {
    const line = lines[index]
    if (line === '  },') return null
    if (line === '    ' + field + ': {') {
      for (let inner = index + 1; inner < lines.length; inner += 1) {
        if (lines[inner] === '    },') return { start: index, end: inner }
      }
      return null
    }
    if (line.indexOf('    ' + field + ': ') === 0) return { start: index, end: index }
  }
  return null
}

function sourceEol(text) {
  const hasCrlf = text.includes('\r\n')
  const remaining = text.replace(/\r\n/g, '')
  if (remaining.includes('\r') || (hasCrlf && remaining.includes('\n'))) throw new Error('源码换行混合或不受支持')
  return hasCrlf ? '\r\n' : '\n'
}

function fieldText(sourceText, section, field) {
  const eol = sourceEol(sourceText)
  const lines = sourceText.split(eol)
  const span = fieldSpan(lines, section, field)
  if (span === null) return null
  return lines.slice(span.start, span.end + 1).join(eol)
}

// 只替换观测型字段的行区间：策略型字段与其余源码逐字不动。
function spliceBaseline(sourceText, observed, baseline) {
  const eol = sourceEol(sourceText)
  const lines = sourceText.split(eol)
  const edits = []
  for (const pair of OBSERVED_FIELDS) {
    const id = pair[0] + '.' + pair[1]
    const span = fieldSpan(lines, pair[0], pair[1])
    if (span === null) throw new Error('未能在源码中定位基线字段 ' + id)
    const renderer = OBSERVED_RENDERERS[id]
    if (renderer === undefined) throw new Error('观测型字段缺少渲染器：' + id)
    const oldValue = baseline[pair[0]][pair[1]]
    const newValue = observed[pair[0]][pair[1]]
    const multiset = MULTISET_OBSERVED_FIELDS.has(id)
    if (canonicalJson(compareViewOf(oldValue, multiset)) !== canonicalJson(compareViewOf(newValue, multiset))) {
      edits.push({ start: span.start, end: span.end, lines: renderer(oldValue, newValue) })
    }
  }
  edits.sort((left, right) => right.start - left.start)
  const output = lines.slice()
  for (const edit of edits) output.splice(edit.start, edit.end - edit.start + 1, ...edit.lines)
  return output.join(eol)
}

// 跳过字符串与注释，定位 `const BASELINE = { ... }` 字面量的边界，供回写后重新解析自身。
function findBaselineLiteral(sourceText) {
  const anchor = 'const BASELINE = '
  const at = sourceText.indexOf(anchor)
  if (at < 0) return null
  let index = at + anchor.length
  if (sourceText[index] !== '{') return null
  const start = index
  let depth = 0
  let quote = ''
  while (index < sourceText.length) {
    const char = sourceText[index]
    if (quote !== '') {
      if (char === '\\') {
        index += 2
        continue
      }
      if (char === quote) quote = ''
      index += 1
      continue
    }
    if (char === "'" || char === '"' || char === '`') {
      quote = char
      index += 1
      continue
    }
    if (char === '/' && sourceText[index + 1] === '/') {
      while (index < sourceText.length && sourceText[index] !== '\n') index += 1
      continue
    }
    if (char === '{') depth += 1
    if (char === '}') {
      depth -= 1
      if (depth === 0) return { start: start, end: index, text: sourceText.slice(start, index + 1) }
    }
    index += 1
  }
  return null
}

// 候选在发布之前验证；基线以外的 ESM 源必须逐字不变。
function verifyCandidate(text, before, observed) {
  const eol = sourceEol(before)
  if (sourceEol(text) !== eol) return '候选换行风格变化'
  if (!text.startsWith('#!/usr/bin/env node' + eol)) return '候选 shebang 不在首行'
  if (!text.endsWith('main()' + eol)) return '候选入口 main() 不在文件末尾'
  const literal = findBaselineLiteral(text)
  if (literal === null) return '回写后未能定位 BASELINE 字面量'
  let parsed
  try {
    parsed = new Function('return (' + literal.text + ')')()
  } catch (error) {
    return '回写后 BASELINE 字面量语法不通过：' + messageOf(error)
  }
  if (parsed === null || typeof parsed !== 'object') return '回写后 BASELINE 字面量不是对象'
  for (const pair of OBSERVED_FIELDS) {
    const id = pair[0] + '.' + pair[1]
    const multiset = MULTISET_OBSERVED_FIELDS.has(id)
    const expected = canonicalJson(compareViewOf(observed[pair[0]][pair[1]], multiset))
    const actual = canonicalJson(compareViewOf(parsed[pair[0]] === undefined ? undefined : parsed[pair[0]][pair[1]], multiset))
    if (actual !== expected) return '回写后观测型字段 ' + id + ' 与扫描事实不一致'
  }
  for (const pair of POLICY_FIELDS) {
    const id = pair[0] + '.' + pair[1]
    const expected = canonicalJson(BASELINE[pair[0]][pair[1]])
    const actual = canonicalJson(parsed[pair[0]] === undefined ? undefined : parsed[pair[0]][pair[1]])
    if (actual !== expected) return '回写后策略型字段取值 ' + id + ' 被改动'
    const beforeSpan = fieldText(before, pair[0], pair[1])
    const afterSpan = fieldText(text, pair[0], pair[1])
    if (beforeSpan === null || afterSpan === null || beforeSpan !== afterSpan) return '回写后策略型字段源码 ' + id + ' 被改动'
  }
  const beforeLiteral = findBaselineLiteral(before)
  if (beforeLiteral === null) return '回写前未能定位 BASELINE 字面量'
  if (text.slice(0, literal.start) !== before.slice(0, beforeLiteral.start)) return '回写后 BASELINE 之前的源码被改动'
  if (text.slice(literal.end + 1) !== before.slice(beforeLiteral.end + 1)) return '回写后 BASELINE 之后的源码被改动'
  return ''
}

function snapshotFile(path) {
  const stat = lstatSync(path)
  if (!stat.isFile()) throw new Error('目标不是普通文件：' + path)
  return { bytes: readFileSync(path), mode: stat.mode & 0o7777, stat }
}

function sameSnapshot(actual, expected) {
  return actual.mode === expected.mode && actual.bytes.equals(expected.bytes)
}

// 单次调用内发布：保留独占原镜像，失败只恢复归属明确的本轮产物。
function publishBaseline(path, before, after, validate) {
  let phase = '暂存目录', temp, staged, backup, owned, published = false, retain = false, firstError = null
  const aftermath = []
  try {
    temp = mkdtempSync(join(dirname(path), '.fence-update-'))
    staged = join(temp, 'candidate')
    backup = join(temp, 'original')
    phase = '暂存'
    writeFileSync(backup, before.bytes, { mode: before.mode, flag: 'wx' })
    writeFileSync(staged, after, { mode: before.mode, flag: 'wx' })
    chmodSync(backup, before.mode)
    chmodSync(staged, before.mode)
    phase = '暂存自检'
    owned = snapshotFile(staged)
    if (!owned.bytes.equals(after) || owned.mode !== before.mode || !sameSnapshot(snapshotFile(backup), before)) throw new Error('暂存字节或 mode 不符')
    validate(owned.bytes.toString('utf8'))
    phase = '发布前核对'
    if (!sameSnapshot(snapshotFile(path), before)) throw new Error('目标与原快照不同，拒绝覆盖')
    phase = '发布'
    renameSync(staged, path)
    published = true
    phase = '发布后自检'
    const target = snapshotFile(path)
    if (!sameSnapshot(target, owned)) throw new Error('发布后字节或 mode 不符')
    validate(target.bytes.toString('utf8'))
  } catch (error) {
    firstError = new Error(phase + '：' + messageOf(error))
    if (published) {
      retain = true
      try {
        const target = snapshotFile(path)
        const sameInode = owned.stat.ino !== 0 && owned.stat.ino === target.stat.ino && owned.stat.dev === target.stat.dev
        if (!sameInode && !sameSnapshot(target, owned)) throw new Error('目标归属未知，不覆盖')
        if (!sameSnapshot(snapshotFile(backup), before)) throw new Error('原镜像验证不通过')
        renameSync(backup, path)
        if (!sameSnapshot(snapshotFile(path), before)) throw new Error('恢复后未通过读回复核')
        retain = false
      } catch (restoreError) { aftermath.push('恢复失败：' + messageOf(restoreError) + '；检查本轮暂存目录 ' + temp) }
    }
  } finally {
    if (temp && !retain) {
      for (const file of [staged, backup]) {
        try { unlinkSync(file) } catch (error) { if (error.code !== 'ENOENT') aftermath.push('清理失败 ' + file + '：' + messageOf(error)) }
      }
      try { rmdirSync(temp) } catch (error) { aftermath.push('清理失败 ' + temp + '：' + messageOf(error)) }
    }
  }
  if (firstError || aftermath.length) throw new Error([firstError?.message ?? '发布已提交', ...aftermath].join('；'))
}

function runUpdate() {
  const selfPath = fileURLToPath(import.meta.url)
  let stage = '观测扫描'
  try {
    const observed = observeBaseline(scanSources(collectSources(REPO_ROOT)))
    stage = '读取原文件'
    const original = snapshotFile(selfPath)
    const before = original.bytes.toString('utf8')
    if (!Buffer.from(before).equals(original.bytes)) throw new Error('原文件不是无损 UTF-8')
    stage = '生成并验证候选'
    const after = spliceBaseline(before, observed, BASELINE)
    const validate = text => {
      const problem = verifyCandidate(text, before, observed)
      if (problem) throw new Error(problem)
    }
    validate(after)
    if (after === before) {
      console.log('宿主耦合边界围栏：--update 无需回写，观测事实一致')
      return
    }
    stage = '回写事务'
    publishBaseline(selfPath, original, Buffer.from(after), validate)
    console.log('宿主耦合边界围栏：观测型基线已发布并读回；请用 --print-doc 同步台账⑯生成段')
  } catch (error) {
    process.stderr.write('宿主耦合边界围栏：--update ' + stage + '失败：' + messageOf(error) + '\n')
    process.exitCode = 1
  }
}

// ── B1-1 --print-doc：只打印台账 ⑯ 数值表，不写盘 ──────────────────────────────────
// 沿用 scripts/generate-runtime-defaults.mjs 的成对标记范式：两个常量各在台账中恰好出现一次。
const DOC_PATH = 'pe-test/docs/ai-宿主耦合台账.md'
const DOC_BEGIN_MARKER = '<!-- BEGIN GENERATED: ⑯-R1-R9-BASELINE（由围栏脚本 --print-doc 生成，手改无效） -->'
const DOC_END_MARKER = '<!-- END GENERATED: ⑯-R1-R9-BASELINE -->'

function countMarker(text, marker) {
  let count = 0
  let at = text.indexOf(marker)
  while (at >= 0) {
    count += 1
    at = text.indexOf(marker, at + marker.length)
  }
  return count
}


// R4 排除项里唯一属于「血缘行」的钩子名：在台账 ⑯ 中单独成句说明，其余排除项按清单列举。
const LINEAGE_HOOK = 'agent-preset/selected'

// 台账 ⑯ 数值表文本：字段顺序与台账 ⑯ 节一致（R1 → R2 → R3 → R4 事件 → R4 排除项 → R5 → R6 → R7 → R8 → R9）。
function formatDocBlock(baseline) {
  const code = (value) => '`' + String(value) + '`'
  const lines = []
  const r1Files = Object.keys(baseline.R1.whitelist).map((file) => code(file) + '＝' + baseline.R1.whitelist[file].map((spec) => code(spec)).join(' + '))
  // 空列表不得渲染成「）：。」：白名单为空时给明确表述，非空时仍逐个渲染文件与说明符。
  const r1Head = '- R1 外部包静态 import 白名单（非相对、非 node: 说明符；node: 内建不纳入，归宿主地盘侧规则）（包级 + 文件级说明符多重集）：'
  lines.push(r1Files.length === 0 ? r1Head + '当前无登记项。' : r1Head + r1Files.join('；') + '。')
  const r2Files = Object.keys(baseline.R2.whitelist)
  const r2Counts = r2Files.map((file) => baseline.R2.whitelist[file])
  const r2Uniform = r2Counts.length > 0 && r2Counts.every((count) => count === r2Counts[0])
  const r2Text = r2Uniform
    ? r2Files.map((file) => code(file)).join('、') + ' 各 ' + r2Counts[0] + ' 处'
    : r2Files.map((file) => code(file) + '＝' + baseline.R2.whitelist[file] + ' 处').join('、')
  lines.push('- R2 createRequire 白名单（标识符出现次数）：' + r2Text + '；非白名单 `createRequire` 基线 0。')
  // R3 段（位置白名单口径）：ctx 侧输出各文件登记的位置标记清单（四类标记含义随行说明，其中 spread 不可登记、命中即判红），inject 侧仍按计数口径描述；
  // 不再输出 R3_RULES 的正则源码，也不再输出 ctx/inject 二元组与合计。
  const r3Allowed = baseline.R3.allowedCtx === undefined ? {} : baseline.R3.allowedCtx
  const r3Files = Object.keys(baseline.R3.whitelist).map((file) => {
    const marks = Object.prototype.hasOwnProperty.call(r3Allowed, file) ? r3Allowed[file] : []
    const markText = marks.length === 0 ? '无（该文件不持有宿主 ctx）' : marks.map((mark) => code(mark)).join('、')
    return code(file) + ' ctx 位置＝' + markText + '，inject ' + baseline.R3.whitelist[file][1] + ' 处'
  })
  lines.push('- R3 宿主读取点位置白名单（先剥码（剥离注释与字符串字面量）再判定，与 R6 同口径）：ctx 侧不按成员访问计数，改为逐站点位置判定 —— 位置标记四类：`apply`／`createHostPort`／`createClientHost`（作为第一实参的括号前标识符）、`body:<函数名>`（该登记函数的函数体内）、`spread`（把 ctx 对象本身展开出去：`{ ...ctx }`／`[...ctx]`／`f(...ctx)`，属真实逃逸、不可登记，登记即等于放行一次真实泄漏，故命中即判红）、以及其余一律判红的未登记位置；对象键位置的 `ctx`（`{ ctx: host }`）是键名、不携带宿主对象，不产出站点。inject 侧仍按 `inject = [...]` 声明计数（合计 ' + baseline.R3.total.inject + ' 处）。登记：' + r3Files.join('、') + '。项目的自有 options 包（`ctxPkg`）是成员访问形态，不产出 ctx 站点，不登记。')
  const events = baseline.R4.events
  const r4Files = Object.keys(baseline.R4.whitelist).map((file) => {
    const counts = baseline.R4.whitelist[file]
    const names = Object.keys(counts)
    const sum = names.reduce((acc, name) => acc + counts[name], 0)
    const parts = names.length === 1 && sum === 1 ? names.slice() : names.map((name) => name + '×' + counts[name])
    return code(file) + ' ' + sum + '（' + parts.join('、') + '）'
  })
  lines.push('- R4 宿主事件字面量（带引号精确 token 计数，' + events.length + ' 项显式清单）：' + events.map((event) => code(event)).join('、') + '（`tool/ptc-dispatch` 不吸收 `-start`）。基线：' + r4Files.join('、') + '。')
  const excluded = baseline.R4.excludedHooks
  const lineageAt = excluded.indexOf(LINEAGE_HOOK)
  const ordinary = lineageAt >= 0 ? excluded.slice(0, lineageAt).concat(excluded.slice(lineageAt + 1)) : excluded
  let excludedText = '- R4 排除项（不计入 R4）：`agent/*` 与 `tools/*` 钩子名——' + ordinary.join('、')
  excludedText += '（这些钩子名不进 R4 事件清单，也不单独登记 R3 位置：R3 只看 ctx 站在哪个位置，不看钩子名字面量）'
  if (lineageAt >= 0) excludedText += '；以及血缘行 ' + LINEAGE_HOOK + '（usage 侧自证，由 usage-ledger 侧单独判定，不并入本表）'
  excludedText += '。'
  lines.push(excludedText)
  const zeroTouch = baseline.R5.zeroTouchFiles
  lines.push('- R5 零触点 ' + zeroTouch.length + ' 文件（R1-R4 全部必须 0 命中）：' + zeroTouch.map((file) => code(file)).join('、') + '。')
  const r6Allowed = baseline.R6.allowedFiles
  // 空清单不得渲染成「允许清单＝（…）」空挂：无登记项时写明当前无额外豁免，非空时仍逐个列出（与 R1 的空列表分支同口径）。
  const r6AllowedText = r6Allowed.length === 0
    ? '当前无额外豁免（仅 ' + code(HOST_SCOPE_PREFIX) + ' 前缀；清单只能人工改，`--update` 永不回写）'
    : '允许清单＝' + r6Allowed.map((file) => code(file)).join('、') + '（清单只能人工改，`--update` 永不回写）'
  lines.push('- R6 exec 形状直读守卫（策略型：exec 形状只允许宿主适配层读）：先剥离注释与字符串字面量，再按五类形态（任意成员 exec.x、计算成员 exec[x]、解构 const { x } = exec、展开 ...exec、遍历 Object.keys(exec) 与 for-of exec）判红；' + code(HOST_SCOPE_PREFIX) + ' 前缀免检，' + r6AllowedText + '。')
  const r7Files = Object.keys(baseline.R7.allowedExports)
  const r7Count = r7Files.reduce((sum, file) => sum + baseline.R7.allowedExports[file].length, 0)
  const internal = baseline.R7.internalOnlyFiles.map(code).join('、') || '无'
  lines.push('- R7 lib/host 导出封闭白名单（策略型 allowedExports ' + r7Count + ' 项 + internalOnlyFiles；观测型 imports）：内部独占＝' + internal + '，仅供宿主内使用；其他非 host 引用须满足登记。策略型字段只手工维护，--update 不回写。')
  lines.push('- R8 宿主事实旁路守卫（策略型 forbiddenSpecifiers／forbiddenIdentifiers／allowedEnvReads + 观测型 facts）：非 host 文件禁止 node:os 导入、禁止 DSH_ 前缀环境变量直读与宿主根标识符；允许清单只能人工改，`--update` 不回写策略型三字段；' + code(HOST_SCOPE_PREFIX) + ' 前缀免检。')
  lines.push('- R9 路径授权链守卫（策略型 fdPositionMethods／allowedPathArgs／allowedCallees + 观测型 callFacts）：fs 路径实参必须来自授权函数产物（member 形态或已登记 callee 的 call 形态）或登记变量（variable 形态），字面量与当场构造（join／拼接等 computed 形态）一律判红；fd 位方法豁免；pathContext 不得以含 workspaceRoot/hostDataRoot/hostCapabilities/additionalWorkspaceRoots 键的对象字面量构造；' + code(HOST_SCOPE_PREFIX) + ' 前缀免检。')
  return lines
}

function printDoc() {
  for (const line of formatDocBlock(BASELINE)) console.log(line)
  let docText
  try { docText = readFileSync(join(REPO_ROOT, DOC_PATH), 'utf8') } catch (error) {
    process.stderr.write('INCOMPLETE  台账⑯生成标记未校验：' + DOC_PATH + '；' + messageOf(error) + '\n')
    process.exitCode = 1
    return
  }
  const begin = countMarker(docText, DOC_BEGIN_MARKER)
  const end = countMarker(docText, DOC_END_MARKER)
  if (begin === 1 && end === 1 && docText.indexOf(DOC_BEGIN_MARKER) < docText.indexOf(DOC_END_MARKER)) return
  process.stderr.write('台账 ⑯ 生成标记异常：BEGIN ' + begin + ' 处、END ' + end + ' 处（应依次各一处）\n')
  process.exitCode = 1
}

function printFailures(items, full) {
  // 先登记全部违规；原始通道继续兼容原来的显示模式。
  for (const item of items) for (const detail of item.failures) {
    const legacy = formatFailure(detail)
    const where = detail.file + (detail.line > 0 ? ':' + detail.line : '')
    recordTestAnomaly('FAIL', detail.rule + ' ' + where, detail.message, { detail, legacy })
  }
  const maxLines = 60, maxLength = 500
  let count = 0, clipped = false
  for (const item of items) {
    for (const detail of item.failures) {
      if (!full && count >= maxLines) { clipped = true; break }
      let line = formatFailure(detail)
      if (!full) line = line.replace(/[\r\n]+/g, ' ')
      if (!full && line.length > maxLength) { line = line.slice(0, maxLength - 1) + '…'; clipped = true }
      console.log(line)
      count += 1
    }
    if (!full && count >= maxLines && clipped) break
  }
  if (clipped) console.log('[OUTPUT-LIMIT] 失败详情有省略；使用 --full 查看完整原文。')
}

function main() {
  const argv = process.argv.slice(2)
  if (argv.includes('--update')) { runUpdate(); return }
  if (argv.includes('--print-doc')) { printDoc(); return }
  const full = argv.includes('--full') || argv.includes('--output-mode=full')
  let result, selfTests
  try {
    result = analyze(collectSources(REPO_ROOT))
    selfTests = runSelfTests()
  } catch (error) {
    printFailures([{ failures: [failureOf('扫描', REPO_ROOT, 0, messageOf(error), '')] }], full)
    console.log('通过 0, 失败 1')
    process.exitCode = 1
    return
  }
  const items = result.checks.concat(selfTests)
  const fail = items.filter(item => !item.ok).length
  console.log('宿主耦合边界围栏：扫描 ' + result.scanned + ' 个文件（index.js + lib/**/*.js），规则 ' + result.rules.join('/') + '，自测 ' + selfTests.length + ' 组（纯 W 只读静态扫描）')
  if (fail > 0) { console.log('失败明细：'); printFailures(items, full) }
  console.log('通过 ' + (items.length - fail) + ', 失败 ' + fail)
  process.exitCode = fail === 0 ? 0 : 1
}

main()
