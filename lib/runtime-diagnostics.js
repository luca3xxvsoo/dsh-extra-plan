// 本文件第一参数语义是 lib/host 的 port（宿主作用域入口），不是宿主 ctx：入口按 { ctx: host } 传入，
// 路径事实一律经 port.get 读取（get 是 port 的公开方法），故函数形参与局部变量统一命名 host。
// options.ctx 是调用方字段名，装的仍是 port，逐字保留不改。
import { mkdirSync, appendFileSync } from 'node:fs'
import { join, dirname, isAbsolute } from 'node:path'
import { resolveWorkspacePath, resolveHostPath, prepareWriteTarget } from './path-policy.js'
import { causeChainOf } from './runtime-static.js'

function resolveAbsoluteLogTarget(context, value, purpose) {
  let hostError
  let workspaceError
  try { return resolveHostPath(context, value, { purpose }) } catch (error) { hostError = error }
  try { return resolveWorkspacePath(context, value, { purpose }) } catch (error) { workspaceError = error }
  // 两个根都解析失败时，已有授权根的拒绝比另一个根缺失更能说明原因。
  throw hostError.code === 'ROOT_REQUIRED' ? workspaceError : hostError
}

function diagnosticPreparationError(stage, cause) {
  const rawCode = cause?.code
  const code = typeof rawCode === 'string' && /^[A-Z][A-Z0-9_]{1,39}$/.test(rawCode) ? rawCode : 'PREPARATION_FAILED'
  const underlying = cause?.details?.cause
  const permission = code === 'EACCES' || code === 'EPERM' || underlying === 'EACCES' || underlying === 'EPERM'
  let reason = '诊断日志准备失败'
  if (permission) reason = '没有访问权限'
  else if (code === 'HOST_ROOT_INVALID') reason = '宿主日志根事实非法'
  else if (code === 'HOST_ROOT_CONFLICT') reason = '宿主日志根事实冲突'
  else if (code === 'ROOT_ESCAPE' || code === 'REALPATH_ESCAPE') reason = '诊断路径超出授权根'
  else if (code === 'HOST_RESOURCE_READONLY' || code === 'LINK_WRITE_REJECTED') reason = '诊断路径不允许写入'
  else if (code === 'TARGET_TYPE') reason = '日志目标不是普通文件'
  else if (code === 'PARENT_NOT_DIRECTORY' || code === 'ENOTDIR') reason = '日志父路径不是目录'
  else if (code === 'EEXIST' && stage === 'mkdir') reason = '日志目录位置已被占用'
  else if (code === 'ROOT_UNAVAILABLE' || code === 'ROOT_NOT_DIRECTORY') reason = '已有授权根不可用'
  const hint = underlying === 'EACCES' || underlying === 'EPERM' ? ': ' + underlying : ''
  return Object.assign(new Error(stage + ' [' + code + hint + ']: ' + reason, { cause }), { stage, code })
}

// 入口每个模块实例装配一次；读取路径事实仍发生在每次日志调用时。
export function createRuntimeDiagnostics({ sessionCwdOf, pathContextFor, profileFactsOf, absoluteRoot, defaultDiagnosticFile }) {
  // ── agent/error 回合错误取证落盘（与 recordRequestError 同诊断模式） ──────
  // 宿主在回合/步骤级错误时 emit 'agent/error'（payload = { agent, turn, step, error }，
  // error 为逐字原始错误；派发点 dsh-agent-loop throwError、签名 dsh-tool-cordis
  // api-catalog），宿主不把该错误写 console → 由监听器逐字落盘留证。本插件每个会话
  // 各持一份实例，主会话与全部子代理的任何 runTurn 级错误（含子代理"腰斩"的流建立
  // 失败）都会留痕。
  // 入口以模块级装配的同一绑定导出 recordAgentError 供回归直呼。与 recordRequestError
  // 同模式——整体 try/catch 吞错、写失败一次性 console.warn 防刷屏；落盘文件与
  // 诊断文件始终按已授权日志根解析；缺根时非阻断且不写包目录。
  let agentErrorDiagWarned = false

  function diagnosticTargetOf(host, agent, configured, purpose = 'diagnostics') {
    const cwd = sessionCwdOf(agent)
    const context = pathContextFor(host, cwd)
    const value = typeof configured === 'string' && configured !== '' ? configured : defaultDiagnosticFile
    const bare = !isAbsolute(value) && !/[\\/]/.test(value)
    if (bare) {
      const facts = profileFactsOf(host)
      if (facts.hostState === 'invalid' || facts.hostState === 'conflict') {
        const code = facts.hostState === 'invalid' ? 'HOST_ROOT_INVALID' : 'HOST_ROOT_CONFLICT'
        throw Object.assign(new Error(code), { code })
      }
      if (context === null) return null
      if (facts.hostState === 'valid' && facts.hostDataRoot !== null) return resolveHostPath(context, join('logs', 'dsh-extra-plan', value), { purpose })
      if (facts.hostState === 'missing' && absoluteRoot(cwd) !== null) return resolveWorkspacePath(context, join('.extra-plan', 'logs', value), { purpose })
      return null
    }
    if (context === null) return null
    if (isAbsolute(value)) return resolveAbsoluteLogTarget(context, value, purpose)
    return resolveWorkspacePath(context, value, { purpose })
  }

  function prepareDiagnosticPath(host, agent, configured, opts) {
    let stage = 'resolve-target'
    try {
      const target = diagnosticTargetOf(host, agent, configured)
      if (target === null) return ''
      stage = 'preflight-parent'
      const context = pathContextFor(host, sessionCwdOf(agent))
      if (context === null) return ''
      const parent = target.kind === 'host'
        ? resolveHostPath(context, dirname(target.path), { purpose: 'diagnostics' })
        : resolveWorkspacePath(context, dirname(target.path), { purpose: 'diagnostics' })
      prepareWriteTarget(context, parent, { expectedType: 'any', purpose: 'diagnostics' })
      stage = 'mkdir'
      mkdirSync(parent.path, { recursive: true })
      stage = 'preflight-file'
      prepareWriteTarget(context, target, { expectedType: 'file', purpose: 'diagnostics' })
      return target.path
    } catch (error) {
      if (opts?.reportPreparationError === true && !(stage === 'resolve-target' && error?.code === 'ROOT_REQUIRED')) {
        throw diagnosticPreparationError(stage, error)
      }
      return ''
    }
  }

  function appendDiagnostic(host, agent, configured, row, opts) {
    const path = prepareDiagnosticPath(host, agent, configured, opts)
    if (path === '') return false
    appendFileSync(path, JSON.stringify(row) + '\n', { encoding: 'utf8' })
    return true
  }

  function recordAgentError(payload, options = {}) {
    try {
      const sessionId = payload?.agent?.session?.header?.id
      const row = {
        ts: new Date().toISOString(),
        sessionId: typeof sessionId === 'string' ? sessionId : '',
        turn: payload.turn,
        step: payload.step,
        chain: causeChainOf(payload.error, 8),
      }
      if (!appendDiagnostic(options.ctx, payload?.agent, 'extra-plan-agent-errors.jsonl', row, { reportPreparationError: true })) throw new Error('agent diagnostics root unavailable')
    } catch (error) {
      if (!agentErrorDiagWarned) {
        agentErrorDiagWarned = true
        console.warn('extra-plan: agent-error diagnostics write failed: ' + (error instanceof Error ? error.message : String(error)))
      }
    }
  }

  return { prepareDiagnosticPath, appendDiagnostic, recordAgentError }
}
