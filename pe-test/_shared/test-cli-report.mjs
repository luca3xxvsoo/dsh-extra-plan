import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync, writeSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createPathContext, prepareWriteTarget, resolveWorkspacePath } from '../../lib/path-policy.js'
import { getWorkspaceRoot, makeFixtureDir } from './workspace-paths.mjs'
import { parseOutputMode, writeRawEvidence } from './test-output.mjs'
import { classifyAuto, classifyForensic, hasCapturedAutoFailure, parseAutoOutput, statsSummary } from '../tools/一键step测试.mjs'

const ROOT = getWorkspaceRoot()
const CONTEXT = createPathContext({ workspaceRoot: ROOT })
const PRELOAD = new URL('./host-preload.mjs', import.meta.url).href
const REPORT_ROOT = join(ROOT, 'pe-test', 'reports')
const MISSING_PREFIX = '缺少 DSH_INSTALL_ROOT：请指定包含 node_modules 的 DSH 安装前缀。'
const clean = (value) => String(value ?? '').replace(/[\x00-\x1f\x7f\u2028\u2029]+/gu, ' ').trim()
const brief = (value, limit) => { const s = clean(value); return s.length > limit ? s.slice(0, limit - 1) + '…' : s }
const firstLine = (value) => String(value ?? '').split(/\r?\n/u, 1)[0]

function reportTarget(path, expectedType = 'file') {
  return prepareWriteTarget(CONTEXT, resolveWorkspacePath(CONTEXT, path, { purpose: 'test-report' }), { expectedType })
}

export function newReportDirectory(label) {
  let root
  try { root = reportTarget(REPORT_ROOT, 'directory').path } catch (error) {
    if (error?.code !== 'TARGET_MISSING') throw error
    root = reportTarget(REPORT_ROOT).path
    mkdirSync(root, { recursive: true })
    reportTarget(root, 'directory')
  }
  const dir = reportTarget(join(root, label + '-' + randomUUID())).path
  mkdirSync(dir)
  return reportTarget(dir, 'directory').path
}

export function writeTestReport(path, content) {
  const target = reportTarget(path)
  writeFileSync(target.path, content, { encoding: 'utf8', flag: 'wx' })
  return target.path
}

// Raw mode changes presentation only. Caller-supplied paths and authorization remain unchanged.
export function testRawEnv(env, script, indexPath) {
  const next = { ...env, DSH_TEST_RAW_ENTRY: pathToFileURL(resolve(script)).href }
  delete next.DSH_TEST_DIAGNOSTICS
  if (indexPath !== undefined) next.DSH_TEST_DIAGNOSTICS = indexPath
  return next
}

export function captureTestInvocation({ argv, captureDir, env = process.env, timeout = 120000, cwd }) {
  const directory = reportTarget(captureDir, 'directory').path
  const stdoutPath = reportTarget(join(directory, 'stdout.log')).path
  const stderrPath = reportTarget(join(directory, 'stderr.log')).path
  const indexPath = writeTestReport(join(directory, 'anomalies.jsonl'), '')
  const childEnv = testRawEnv(env, argv[argv[0] === '--import' ? 2 : 0], indexPath)
  let stdoutFd, stderrFd, result
  try {
    stdoutFd = openSync(stdoutPath, 'wx')
    stderrFd = openSync(stderrPath, 'wx')
    result = spawnSync(process.execPath, argv, { cwd, env: childEnv, timeout, stdio: ['ignore', stdoutFd, stderrFd] })
  } finally {
    if (stdoutFd !== undefined) closeSync(stdoutFd)
    if (stderrFd !== undefined) closeSync(stderrFd)
  }
  const stdout = readFileSync(reportTarget(stdoutPath).path)
  const stderr = readFileSync(reportTarget(stderrPath).path)
  const diagnostics = []
  for (const line of readFileSync(reportTarget(indexPath).path, 'utf8').split(/\r?\n/u)) {
    if (!line) continue
    try { diagnostics.push(JSON.parse(line)) } catch {
      diagnostics.push({ state: 'INCOMPLETE', location: '异常索引', reason: '诊断记录未完整写入', detail: line })
    }
  }
  return { status: result.status, signal: result.signal, error: result.error, timedOut: result.error?.code === 'ETIMEDOUT', started: Boolean(result.pid), argv, stdout, stderr, out: stdout.toString('utf8') + '\n' + stderr.toString('utf8'), diagnostics }
}

function legacyAnomaly(line, mapCheck) {
  const match = /^(FAIL|INCOMPLETE)(?:[：:]|[ \t]+)(.+)$/u.exec(line)
  if (match && !/^\s*\d+\s*$/u.test(match[2])) return { state: match[1], location: '', reason: match[2].trim() }
  if (/^(?:输入错误|失败)[：:]|^S07-3 FAIL |^G3-DEDUP-ERROR |^未找到(?:目录|会话|日志)|^会话日志文件不存在|^仅支持 v4/u.test(line)) return { state: '异常', location: '', reason: line }
  if (mapCheck && /^\[(?:文件新增|文件删除|文件行数|文件总览|新增|删除|行号|未入表|导航失效|地图|疑似漏检)[^\]]*\]/u.test(line)) return { state: 'FAIL', location: '地图检查', reason: line }
  return null
}

export function collectTestAnomalies(file, result, state, forensic = false) {
  const items = (result.diagnostics ?? []).map((item) => ({ ...item, file }))
  const covered = new Map()
  for (const item of items) {
    if (item.legacy === undefined) continue
    const line = firstLine(item.legacy)
    covered.set(line, (covered.get(line) ?? 0) + 1)
  }
  const mapCheck = file === '代码地图生成.mjs' && result.status !== 0
  // 人眼模式的 stdout 可能含原始用户消息，不能把正文里的 FAIL/INCOMPLETE 当成诊断。
  const legacyText = forensic ? result.stderr?.toString('utf8') ?? '' : result.out ?? ''
  for (const line of legacyText.split(/\r?\n/u)) {
    if (forensic && line === 'INCOMPLETE 会话日志存在缺失或解析/解码失败') continue
    const known = covered.get(line) ?? 0
    if (known > 0) { covered.set(line, known - 1); continue }
    const item = legacyAnomaly(line, mapCheck)
    if (item !== null) items.push({ file, ...item })
  }
  const failure = result.timedOut ? '执行超时（ETIMEDOUT）' : result.error ? '无法启动：' + (result.error.code ?? result.error.message)
    : result.signal ? '被信号中断：' + result.signal : null
  if (failure !== null) items.push({ file, state: '进程异常', location: '子进程', reason: failure })
  else if (items.length === 0 && (state === '失败' || (result.status !== null && result.status !== 0))) {
    const stderr = result.stderr?.toString('utf8').split(/\r?\n/u).map(clean).filter(Boolean) ?? []
    const reason = stderr.find((line) => /^(?:[A-Za-z]*Error(?: \[[^\]]+\])?:|\[host-(?:deps|preload)[:\]])/u.test(line))
      ?? stderr.find((line) => /^(?:未找到|输入错误|失败|缺少|INCOMPLETE|FAIL)/u.test(line)) ?? stderr[0] ?? '退出码 ' + result.status
    items.push({ file, state: '异常', location: '子进程', reason })
  }
  return items
}

export function h1DeferredNotice(file, result) {
  if (file === 'step-01-预设完整性.mjs' && result.skipLines?.some(item => item?.scope === 'H1-NEGATIVE-SPAWN' && item?.code === 'EPERM')) {
    return 'H1 缺包负例 SKIP：spawnSync EPERM，子进程未启动。先记为未验收，继续本轮，轮末向用户汇报；不为此申请沙箱外权限。'
  }
}

export function formatTestSummary(summary, anomalies, reportFile, notice) {
  const lines = [summary]
  for (const [index, item] of anomalies.entries()) {
    const location = brief(item.location, 140)
    lines.push('[' + (index + 1) + '] ' + brief(item.state, 20) + ' ' + brief(item.file, 100) + (location ? ' · ' + location : '') + '：' + brief(item.reason, 240))
  }
  if (notice) lines.push(notice)
  lines.push(reportFile ? '完整报告：' + reportFile : '未生成报告。')
  return lines.join('\n') + '\n'
}

function writeStream(fd, value) {
  const buffer = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8')
  let offset = 0
  while (offset < buffer.length) offset += writeSync(fd, buffer, offset, buffer.length - offset)
}

function combinedState(result, forensic) {
  return forensic ? classifyForensic(result) : classifyAuto(result)
}

// Only the original CLI entry is wrapped; imports and known internal raw captures keep their contracts.
export function enterTestCli(url, options = {}) {
  const entry = process.argv[1]
  if (!entry || pathToFileURL(entry).href !== url || process.env.DSH_TEST_RAW_ENTRY === url) return
  const args = process.argv.slice(2)
  if (options.maintenance?.some((flag) => args.includes(flag))) return
  const prefix = process.env.DSH_INSTALL_ROOT?.trim() ?? ''
  if (options.host === true && prefix === '') {
    writeStream(2, MISSING_PREFIX + '\n测试未启动；未生成报告。\n')
    process.exit(1)
  }
  let fixture, result, anomalies = [], reportFile, setupError, notice
  let capturedAutoFailure = false
  let summary = '测试未启动。'
  try {
    const display = options.fixedCompact ? 'compact' : parseOutputMode(args)
    fixture = makeFixtureDir({ label: 'test-cli-report' })
    const env = { ...process.env, DSH_HOST_DEPS_QUIET: '1' }
    const script = fileURLToPath(url)
    const argv = [...((options.host || options.optionalHost) && prefix ? ['--import', PRELOAD] : []), script, ...args]
    // 独立分项原先没有统一时限；一键子进程仍沿用原先的 120 秒。
    result = captureTestInvocation({ argv, captureDir: fixture.capture, env, timeout: 0 })
    Object.assign(result, parseAutoOutput(result.out))
    const state = combinedState(result, options.forensic)
    capturedAutoFailure = !options.forensic && state === '失败' && hasCapturedAutoFailure(result)
    const file = basename(script)
    if (!options.forensic) notice = h1DeferredNotice(file, result)
    summary = file + '：' + state + (options.forensic && !result.stats ? '' : '；' + statsSummary(result, options.forensic ? undefined : state))
    anomalies = collectTestAnomalies(file, result, state, options.forensic)
    const dir = newReportDirectory(file.replace(/\.mjs$/u, ''))
    const raw = writeRawEvidence({ directory: dir, baseName: '分项', stdout: result.stdout, stderr: result.stderr, exclusive: true })
    const processMeta = { argv, status: result.status, signal: result.signal, error: result.error?.message ?? null, timedOut: result.timedOut, started: result.started, raw, anomalies }
    writeTestReport(join(dir, '运行详情.json'), JSON.stringify(processMeta, null, 2) + '\n')
    reportFile = writeTestReport(join(dir, '测试报告.md'), ['# ' + summary, '', (options.forensic ? '- 退出码：' : '- 子进程退出码：') + result.status, '- 异常记录：' + anomalies.length, ...(notice ? ['- ' + notice] : []), '- [运行详情与完整异常](运行详情.json)', '- [stdout 原文](分项.stdout.raw.log)', '- [stderr 原文](分项.stderr.raw.log)', ''].join('\n'))
    if (display !== 'compact') { writeStream(1, result.stdout); writeStream(2, result.stderr) }
  } catch (error) {
    setupError = error
    if (result !== undefined && reportFile === undefined) summary = '测试子进程已返回；报告未完成。原状态：' + summary
    anomalies.push({ file: basename(entry), state: '报告或启动异常', location: result ? '报告写入' : '初始化', reason: error?.message ?? String(error) })
  } finally {
    if (fixture !== undefined) {
      try { fixture.cleanup() } catch (error) {
        setupError ??= error
        anomalies.push({ file: basename(entry), state: '清理异常', location: '捕获夹具', reason: error?.message ?? String(error) })
      }
    }
  }
  writeStream(1, formatTestSummary(summary, anomalies, reportFile, notice))
  process.exit(result?.status && result.status !== 0 ? result.status : setupError || result?.signal || result?.error || result?.status == null || capturedAutoFailure ? 1 : 0)
}
