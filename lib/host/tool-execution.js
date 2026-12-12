// lib/host/tool-execution.js — ToolExecution 形状适配器（工具执行对象的唯一访问点）。
// 定位：本文件是宿主 ToolExecution（tools/pre-execute、tools/post-execute 钩子的 exec 参数）形状知识的唯一真源：
//       name／arguments／agent／callId／rootCallId／parent／sub／signal 八个字段名只在此登记一次
//       （TOOL_EXECUTION_FIELDS）；其它模块一律经 toolExecutionOf(exec) 产出的 DTO 取用，不再直读 exec.<字段>。
// 边界：不 import 宿主官方 SDK 包（本文件零 import、零外部依赖）；不写盘；不 spawn；不做闸门判定——
//       是否放行、走哪条分支、deny 文案、判定顺序、组拒（任一成员不过即整组拒）语义全部留在调用方
//       （index.js 的 tools/pre-execute 链与 lib/gate-decisions.js）；适配器只把宿主对象摊成事实。
// 两态与失败语义（原样保留）：arguments 可能是字符串或对象。
//   字符串态：argsText = 原样文本（不做任何转换），argsValue = JSON.parse 成功且结果为对象时的解析值；
//     解析抛错 → argsValue = null、argsParseFailed = true，绝不抛出。调用方按原口径自行回落：
//     命令文本走「先认对象态 command，再回落 argsText 原文」，run_code 只认对象态 code，job_output 只认对象态 wait。
//   对象态：argsValue = 原引用，argsText = ''（对象态没有文本）。
// 降级总表（缺字段/类型不符一律返回固定降级值，不抛错；DTO 键集固定，缺省取 '' / null / false / undefined）：
//   exec 缺失或不是对象        → ok=false；toolName=''；args* 全空；agentRef=undefined；callId/rootCallId/rootId=''；
//                               parentRef=undefined；hasSubFlag=false；isSubCall=false；signal=undefined；raw=null
//   name 非字符串              → toolName=''
//   arguments 缺失 / null      → argsState='missing'，argsText=''，argsValue=null，argsParseFailed=false
//   arguments 非字符串非对象    → argsState='other'，同上（按缺失降级）
//   agent 缺失                 → agentRef=undefined、hasAgent=false（保留宿主「未提供」语义，不折成 null）
//   callId / rootCallId 非字符串 → ''
//   rootId 口径                → rootCallId 非空串优先，否则回落 callId（与 runtime-lifecycle 的 recordRunCodeDeny 同口径）
//   parent 缺失                → parentRef=undefined；isSubCall = sub===true || parent!==undefined
//                               （与 run-code-static 的 isRunCodeSubCall 同口径）
//   sub 非 true（含缺失）      → hasSubFlag=false（严格 === true，不做真值折叠）；isSubCall 不因此改变
//   signal 缺失                → signal=undefined（原样透传，调用方自行判空）
// 分工：hasSubFlag（严格 sub === true）与 parentRef（parent 原值，不折叠、不判真值、不转字符串）
//       供需要区分 sub 与 parent 的调用方使用（run_code 静态识别，见 lib/run-code-static.js 的 createRunCodeStatic）；
//       其余调用方继续用 isSubCall（= sub===true || parent!==undefined）即可。
// 说明：raw 是宿主原对象引用，只用于转交仍按旧签名取字段的调用方（如 lib/gate-decisions.js 的闸门函数），
//       不构成新的字段读取；新代码一律读 DTO 字段。

// 宿主 ToolExecution 字段名常量表（8 项，顺序 = 验收口径列举顺序）：只在此登记一次。
export const TOOL_EXECUTION_FIELDS = Object.freeze({
  name: 'name',
  arguments: 'arguments',
  agent: 'agent',
  callId: 'callId',
  rootCallId: 'rootCallId',
  parent: 'parent',
  sub: 'sub',
  signal: 'signal',
})

// 字段名清单与计数：供能力探测、只读复核与完整性断言使用，禁止在别处再列一遍。
export const TOOL_EXECUTION_FIELD_KEYS = Object.freeze([
  TOOL_EXECUTION_FIELDS.name,
  TOOL_EXECUTION_FIELDS.arguments,
  TOOL_EXECUTION_FIELDS.agent,
  TOOL_EXECUTION_FIELDS.callId,
  TOOL_EXECUTION_FIELDS.rootCallId,
  TOOL_EXECUTION_FIELDS.parent,
  TOOL_EXECUTION_FIELDS.sub,
  TOOL_EXECUTION_FIELDS.signal,
])
export const TOOL_EXECUTION_FIELD_COUNT = TOOL_EXECUTION_FIELD_KEYS.length

// arguments 的两态（text / value）与两种缺失（missing / other）：调用方据此判定，不猜形状。
export const ARGS_STATE = Object.freeze({
  TEXT: 'text',
  VALUE: 'value',
  MISSING: 'missing',
  OTHER: 'other',
})

// DTO 固定键集（供下游与验收逐项核对）。
export const TOOL_EXECUTION_DTO_KEYS = Object.freeze([
  'ok',
  'toolName',
  'argsState',
  'argsText',
  'argsValue',
  'argsParseFailed',
  'agentRef',
  'hasAgent',
  'callId',
  'rootCallId',
  'rootId',
  'parentRef',
  'hasSubFlag',
  'isSubCall',
  'signal',
  'raw',
])

function isExecObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function stringOf(value) {
  return typeof value === 'string' ? value : ''
}

// arguments 摊平：字符串态保留原文并尝试解析（失败不抛），对象态保留原引用。
function argsOf(rawArguments) {
  if (rawArguments === undefined || rawArguments === null) {
    return { state: ARGS_STATE.MISSING, text: '', value: null, parseFailed: false }
  }
  if (typeof rawArguments === 'string') {
    let value = null
    let parseFailed = false
    if (rawArguments !== '') {
      try {
        const parsed = JSON.parse(rawArguments)
        value = parsed !== null && typeof parsed === 'object' ? parsed : null
      } catch (error) { parseFailed = true }
    }
    return { state: ARGS_STATE.TEXT, text: rawArguments, value, parseFailed }
  }
  if (typeof rawArguments === 'object') {
    return { state: ARGS_STATE.VALUE, text: '', value: rawArguments, parseFailed: false }
  }
  return { state: ARGS_STATE.OTHER, text: '', value: null, parseFailed: false }
}

const NO_EXECUTION = Object.freeze({
  ok: false,
  toolName: '',
  argsState: ARGS_STATE.MISSING,
  argsText: '',
  argsValue: null,
  argsParseFailed: false,
  agentRef: undefined,
  hasAgent: false,
  callId: '',
  rootCallId: '',
  rootId: '',
  parentRef: undefined,
  hasSubFlag: false,
  isSubCall: false,
  signal: undefined,
  raw: null,
})

// 唯一入口：宿主 ToolExecution → 项目自有 DTO。任何输入都不抛错（非法输入返回固定空 DTO）。
export function toolExecutionOf(exec) {
  if (!isExecObject(exec)) return NO_EXECUTION
  const fields = TOOL_EXECUTION_FIELDS
  const args = argsOf(exec[fields.arguments])
  const agentRef = exec[fields.agent]
  const callId = stringOf(exec[fields.callId])
  const rootCallId = stringOf(exec[fields.rootCallId])
  const parentRef = exec[fields.parent]
  const hasSubFlag = exec[fields.sub] === true
  return {
    ok: true,
    toolName: stringOf(exec[fields.name]),
    argsState: args.state,
    argsText: args.text,
    argsValue: args.value,
    argsParseFailed: args.parseFailed,
    agentRef,
    hasAgent: agentRef !== undefined,
    callId,
    rootCallId,
    rootId: rootCallId !== '' ? rootCallId : callId,
    parentRef,
    hasSubFlag,
    isSubCall: hasSubFlag || parentRef !== undefined,
    signal: exec[fields.signal],
    raw: exec,
  }
}

// 便捷读取（同源，全部经 toolExecutionOf，不二次直读形状）：供只取单字段的调用点使用。
export function toolNameOf(exec) {
  return toolExecutionOf(exec).toolName
}

export function toolArgsOf(exec) {
  const dto = toolExecutionOf(exec)
  return { state: dto.argsState, text: dto.argsText, value: dto.argsValue, parseFailed: dto.argsParseFailed }
}

export function toolCallIdsOf(exec) {
  const dto = toolExecutionOf(exec)
  return { callId: dto.callId, rootCallId: dto.rootCallId, rootId: dto.rootId }
}

export function isSubToolCall(exec) {
  return toolExecutionOf(exec).isSubCall
}
