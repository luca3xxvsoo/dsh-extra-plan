// step-06-08-v4取证回归.mjs — 隔离 v4 取证脚本回归
// 只在工作区内隔离fixture生成 session.v4.jsonl.zstd，不读取生产会话或运行实机人眼项。
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { makeFixtureDir, resolveEvidencePath } from '../_shared/workspace-paths.mjs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { decodedJsonlLines, framesOf } from '../_shared/zstd-frames.mjs'
import { createOutput, sha256Text, writeRawEvidence } from '../_shared/test-output.mjs'
import { enterTestCli, testRawEnv } from '../_shared/test-cli-report.mjs'

enterTestCli(import.meta.url, { host: true })
import { badIdentityResult, call, descriptor, g5MultiFrame, inboxResult, replayJsonl, result, session, skippable, syntheticFrame, writeSession } from '../_shared/session-fixture.mjs'
const { shellMutationReason, childReadonlyGateReason } = await import('../../lib/gate-decisions.js')

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..')
const STEP04 = join(HERE, 'step-04-工具清单查看.mjs')
const STEP05 = join(HERE, 'step-05-会话解码.mjs')
const STEP06 = join(HERE, 'step-06-真实会话查看.mjs')
const STEP07 = join(HERE, 'step-07-子代理模型与引导取证.mjs')
const HOST_PRELOAD = join(ROOT, 'pe-test', '_shared', 'host-preload.mjs')
// v4 会话日志文件名唯一常量：夹具写盘与回放读取共用，避免同一文件名在文件内重复硬编码。
const SESSION_LOG_NAME = 'session.v4.jsonl.zstd'
const previousDshHome = process.env.DSH_HOME
let pass = 0
let fail = 0
let fidelity = 0
let lastAssertionLabel = ''
let incompleteAssertions = 0
const output = createOutput({ argv: process.argv.slice(2) })

function check(label, condition, detail = '') {
  lastAssertionLabel = label
  const actual = detail !== undefined && detail !== '' ? detail : condition
  if (condition) {
    pass += 1
    output.assertion(true, label, true, true)
  } else {
    fail += 1
    output.assertion(false, label, true, actual)
  }
}

// 保真断言：只验证取证工具对畸形或异常输入能如实呈现且不崩，不构成插件规则通过，
// 因此成功不计入通过数（只计入 fidelity 独立赛道），但失败仍计 fail，
// 以便查看器崩掉或不再如实呈现时本脚本照样变红。
function checkFidelity(label, condition, detail = '') {
  lastAssertionLabel = label
  const actual = typeof detail === 'string' && detail !== '' ? detail : condition
  if (condition) {
    fidelity += 1
    output.assertion(true, label, true, true)
  } else {
    fail += 1
    output.assertion(false, label, true, actual)
  }
}

const childDiagnostic = (child, limit = 400) => 'status=' + String(child.status) + '; signal=' + String(child.signal) + '; error=' + (child.error === undefined || child.error === null ? '无' : String(child.error.message ?? child.error)) + '; output=' + String(child.output ?? '').slice(0, limit)
const replayDiagnostic = (replay) => JSON.stringify({ file: replay.file, frameCount: replay.frameCount, rowCount: replay.rowCount, invalid: replay.invalid, invalidRows: replay.invalidRows })
const outputSectionLines = (text, marker) => {
  const lines = String(text).split(/\r?\n/)
  const start = lines.findIndex((line) => line.startsWith(marker))
  if (start < 0) return null
  const body = []
  for (let index = start + 1; index < lines.length; index += 1) {
    if (lines[index].startsWith('--- ') || lines[index].startsWith('INCOMPLETE ')) break
    if (lines[index] !== '') body.push(lines[index])
  }
  return body
}

function checkSyntheticFrame(label, buf, expected) {
  const frames = framesOf(buf)
  check(label + ' 边界恰一帧', frames.length === 1)
  if (frames.length !== 1) return
  const nativeText = zstdDecompressSync(buf.subarray(frames[0].start, frames[0].end)).toString('utf8')
  check(label + ' Node原生解压一致', nativeText === expected)
  const streamed = Array.from(decodedJsonlLines(buf), (row) => row.line).join('\n')
  check(label + ' 流式解码一致', streamed === expected)
}

// G5：内存 RLE、raw、compressed、混合块、多帧与截断 RLE 对照；不触碰真实日志。
const rleFrame = syntheticFrame([{ type: 1, size: 16, payload: Buffer.from([0x61]), last: true }], 16)
const rawPayload = Buffer.from('raw-block', 'utf8')
const rawFrame = syntheticFrame([{ type: 0, size: rawPayload.length, payload: rawPayload, last: true }], rawPayload.length)
const compressedExpected = 'compressed-block fixture'
const compressedFrame = zstdCompressSync(Buffer.from(compressedExpected, 'utf8'))
const mixedFrame = syntheticFrame([
  { type: 1, size: 3, payload: Buffer.from([0x61]), last: false },
  { type: 0, size: 2, payload: Buffer.from('bc', 'utf8'), last: true },
], 5)
checkSyntheticFrame('RLE块', rleFrame, 'a'.repeat(16))
checkSyntheticFrame('raw块', rawFrame, 'raw-block')
checkSyntheticFrame('compressed块', compressedFrame, compressedExpected)
checkSyntheticFrame('RLE+raw混合块', mixedFrame, 'aaabc')
const multiFrame = Buffer.concat([rleFrame, compressedFrame])
const multiFrames = framesOf(multiFrame)
check('多帧边界恰两帧', multiFrames.length === 2)
const multiDecoded = Array.from(decodedJsonlLines(multiFrame), (row) => row.line).join('\n')
check('多帧流式解码一致', multiFrames.length === 2 && multiDecoded === 'a'.repeat(16) + compressedExpected)
const truncatedRle = rleFrame.subarray(0, rleFrame.length - 1)
check('截断RLE不伪造完整帧', framesOf(truncatedRle).length === 0)

// G5 任务11：直接调用修复后的 decodedJsonlLines，并把同一批真实 fixture 交给三只查看器。
function expectDecodedThrow(label, bytes) {
  let threw = false
  try { Array.from(decodedJsonlLines(bytes)) } catch { threw = true }
  check('G5 ' + label + '记为不完整', threw)
}
const g5Session = { type: 'session', data: { id: 'g5-cross', message: '中文跨帧' } }
const g5Header = { type: 'request/header', data: { header: { config: { model: 'g5-model' }, tools: [] } } }
const g5Call = { type: 'tool/call', data: { name: 'save_plan', callId: 'g5-call', arguments: JSON.stringify({ plan: 'ok' }) } }
const g5Result = result('g5-call', undefined, 'g5 save ok')
const g5RawRows = [JSON.stringify(g5Session), '', JSON.stringify(g5Header), JSON.stringify(g5Call), JSON.stringify(g5Result)]
const g5Raw = Buffer.from(g5RawRows.join('\r\n'), 'utf8')
const g5Utf8Cut = g5Raw.indexOf(Buffer.from('中', 'utf8')) + 1
const g5ValidCompressed = g5MultiFrame(g5Raw, [g5Utf8Cut, Math.max(g5Utf8Cut + 1, Math.floor(g5Raw.length / 2)), g5Raw.length])
const g5SkippableCompressed = Buffer.concat([skippable(Buffer.from('legal-skippable', 'utf8')), g5ValidCompressed])
const g5BadRaw = Buffer.from([JSON.stringify(g5Session), 'bad-json', JSON.stringify(g5Header), JSON.stringify(g5Call), JSON.stringify(g5Result)].join('\r\n'), 'utf8')
const g5BadCompressed = g5MultiFrame(g5BadRaw, [g5BadRaw.length])
const g5InvalidUtf8Raw = Buffer.concat([Buffer.from(JSON.stringify(g5Session) + '\r\n', 'utf8'), Buffer.from([0xe4]), Buffer.from('\r\n' + JSON.stringify(g5Header), 'utf8')])
const g5InvalidUtf8Compressed = g5MultiFrame(g5InvalidUtf8Raw, [Buffer.byteLength(JSON.stringify(g5Session) + '\r\n', 'utf8') + 1, g5InvalidUtf8Raw.length])
const g5TruncatedCompressed = g5ValidCompressed.subarray(0, g5ValidCompressed.length - 1)
const g5NoFrame = Buffer.from([0x28, 0xb5, 0x2f])
const g5EmptyCompressed = zstdCompressSync(Buffer.from('\r\n', 'utf8'))
const g5NoSaveCompressed = zstdCompressSync(Buffer.from(JSON.stringify(g5Session), 'utf8'))
// 只计真实解码期间的帧头读取；旧的全后缀重扫会产生二次方计数。
const linearFrameCount = 256
const linearFrame = zstdCompressSync(Buffer.from('{}\n', 'utf8'))
const linearInput = Buffer.concat(Array(linearFrameCount).fill(linearFrame))
const originalReadUInt32LE = Buffer.prototype.readUInt32LE
let frameHeaderReads = 0
let linearLines
try {
  Buffer.prototype.readUInt32LE = function (...args) {
    frameHeaderReads += 1
    return originalReadUInt32LE.apply(this, args)
  }
  linearLines = Array.from(decodedJsonlLines(linearInput))
} finally {
  Buffer.prototype.readUInt32LE = originalReadUInt32LE
}
check('主会话复核：多帧边界扫描随帧数线性增长', linearLines.length === linearFrameCount && frameHeaderReads <= 4 * linearFrameCount, 'frames=' + linearFrameCount + ', headerReads=' + frameHeaderReads)
const embeddedFrameInput = Buffer.concat([
  zstdCompressSync(Buffer.from(JSON.stringify(g5Session) + '\n', 'utf8')),
  skippable(zstdCompressSync(Buffer.from('not-an-event\n', 'utf8'))),
  zstdCompressSync(Buffer.from(JSON.stringify(g5Header) + '\n', 'utf8')),
])
const embeddedFrameLines = Array.from(decodedJsonlLines(embeddedFrameInput))
check('主会话复核：skippable载荷内嵌zstd帧仍整段跳过', embeddedFrameLines.length === 2 && JSON.parse(embeddedFrameLines[0].line).type === 'session' && JSON.parse(embeddedFrameLines[1].line).type === 'request/header')

const g5Decoded = Array.from(decodedJsonlLines(g5ValidCompressed))
check('G5 跨帧JSONL逐逻辑行数量', g5Decoded.length === 5)
check('G5 跨帧UTF8中文完整', JSON.parse(g5Decoded[0].line).data.message === '中文跨帧')
check('G5 CRLF空行保留且不虚增', g5Decoded[1].line.trim() === '')
check('G5 末行无换行仍输出', g5Decoded[4].line.trim().startsWith('{'))
check('G5 行号按完整解压JSONL递增', g5Decoded.map((row) => row.lineNo).join(',') === '1,2,3,4,5')
const g5SkippedDecoded = Array.from(decodedJsonlLines(g5SkippableCompressed))
check('G5 合法skippable片段兼容且不污染首事件', g5SkippedDecoded.length === 5 && JSON.parse(g5SkippedDecoded[0].line).data.id === 'g5-cross')
expectDecodedThrow('截断普通帧', g5TruncatedCompressed)
expectDecodedThrow('无完整帧', g5NoFrame)
expectDecodedThrow('非法UTF8', g5InvalidUtf8Compressed)

function runScript(script, args, extraEnv = {}) {
  const captureSequenceValue = ++captureSequence
  const captureDir = join(v4Fixture.capture, 'capture-' + String(captureSequenceValue))
  const childTemp = join(v4Fixture.temp, 'child-' + String(captureSequenceValue))
  mkdirSync(captureDir, { recursive: true })
  mkdirSync(childTemp, { recursive: true })
  const stdoutPath = join(captureDir, 'stdout.log')
  const stderrPath = join(captureDir, 'stderr.log')
  const stdoutFd = openSync(stdoutPath, 'w')
  const stderrFd = openSync(stderrPath, 'w')
  const envBase = { ...process.env, ...extraEnv, TEMP: childTemp, TMP: childTemp, TMPDIR: childTemp }
  const env = [STEP04, STEP05, STEP06, STEP07].includes(script) ? testRawEnv(envBase, script) : envBase
  delete env.DSH_HOME
  delete env.DSH_PROFILE
  delete env.DSH_EXTRA_PLAN_CONFIG_PATH
  delete env.SESSION_ID
  if (!Object.prototype.hasOwnProperty.call(extraEnv, 'PLANNER_PROMPT_SUFFIX')) delete env.PLANNER_PROMPT_SUFFIX
  const preload = pathToFileURL(HOST_PRELOAD).href
  const scriptArgv = [script, ...args]
  const argv = [process.execPath, '--import', preload, ...scriptArgv]
  let child
  try {
    child = spawnSync(process.execPath, argv.slice(1), {
      cwd: ROOT,
      env,
      timeout: 120000,
      stdio: ['ignore', stdoutFd, stderrFd],
    })
  } finally {
    closeSync(stdoutFd)
    closeSync(stderrFd)
  }
  const stdout = readFileSync(stdoutPath, 'utf8')
  const stderr = readFileSync(stderrPath, 'utf8')
  const output = stdout + stderr
  const raw = writeRawEvidence({ directory: v4EvidenceRoot, baseName: 'child-' + String(captureSequenceValue), stdout, stderr })
  const error = child.error === undefined || child.error === null
    ? null
    : {
        name: child.error.name ?? null,
        code: child.error.code ?? null,
        message: child.error.message ?? String(child.error),
        stack: child.error.stack ?? null,
      }
  const evidence = {
    node: process.execPath,
    preload,
    preloadPath: HOST_PRELOAD,
    script,
    args,
    scriptArgv,
    argv,
    cwd: ROOT,
    DSH_INSTALL_ROOT: env.DSH_INSTALL_ROOT ?? null,
    status: child.status,
    signal: child.signal,
    error,
    raw: { ...raw, combined: { bytes: raw.bytes, lines: raw.lines, sha256: raw.sha256 } },
  }
  v4EvidenceRecords.push(evidence)
  writeFileSync(v4EvidenceIndexPath, JSON.stringify(v4EvidenceRecords, null, 2) + '\n')
  if (output.mode === 'full') console.log('V4_CHILD_EVIDENCE ' + JSON.stringify(evidence))
  rmSync(captureDir, { recursive: true, force: true })
  return { status: child.status, signal: child.signal, stdout, stderr, output, error: child.error, argv, scriptArgv, raw }
}

function countOf(text, value) {
  return String(text).split(value).length - 1
}

function rawLineCount(text) {
  return text === '' ? 0 : text.split(/\r?\n/).length - (text.endsWith('\n') ? 1 : 0)
}

function checkRawEvidence(label, raw, stdout, stderr) {
  for (const [channel, expected] of [['stdout', stdout], ['stderr', stderr]]) {
    const file = Array.isArray(raw?.files) ? raw.files.find((entry) => entry.channel === channel) : undefined
    const actual = typeof file?.path === 'string' && existsSync(file.path) ? readFileSync(file.path, 'utf8') : null
    check(label + ' ' + channel + '原文/bytes/lines/SHA', file !== undefined && actual === expected && file.bytes === Buffer.byteLength(expected, 'utf8') && file.lines === rawLineCount(expected) && file.sha256 === sha256Text(expected))
  }
  const combined = String(stdout) + String(stderr)
  check(label + ' combined=stdout+stderr bytes/lines/SHA', raw?.bytes === Buffer.byteLength(combined, 'utf8') && raw?.lines === rawLineCount(combined) && raw?.sha256 === sha256Text(combined))
}

const v4Fixture = makeFixtureDir({ label: 'v4-forensics' })
const fixtureHome = v4Fixture.home
const v4EvidenceRoot = resolveEvidencePath(join('v4', basename(v4Fixture.root)))
const v4EvidenceIndexPath = join(v4EvidenceRoot, 'index.json')
const v4EvidenceRecords = []
mkdirSync(v4EvidenceRoot, { recursive: true })
console.log('V4_EVIDENCE_ROOT=' + v4EvidenceRoot)
let captureSequence = 0
let cleaned = false
try {
  const sessionsRoot = join(fixtureHome, 'sessions')
  const exactSessionArgs = (sessionDir, ...domainArgs) => ['--host-root', fixtureHome, '--session-dir', sessionDir, ...domainArgs]
  const idSessionArgs = (sessionId, sessionsDir = sessionsRoot, ...domainArgs) => ['--host-root', fixtureHome, '--session', sessionId, '--sessions-dir', sessionsDir, ...domainArgs]
  function writeG5Workspace(label, bytes) {
    const workspace = join(sessionsRoot, 'g5-' + label + '-workspace')
    const sessionDir = join(workspace, 'g5-' + label + '-main')
    mkdirSync(sessionDir, { recursive: true })
    writeFileSync(join(sessionDir, SESSION_LOG_NAME), bytes)
    return sessionDir
  }
  const g5ValidWorkspace = writeG5Workspace('valid-skippable', g5SkippableCompressed)
  const g5BadWorkspace = writeG5Workspace('bad-json', g5BadCompressed)
  const g5InvalidUtf8Workspace = writeG5Workspace('invalid-utf8', g5InvalidUtf8Compressed)
  const g5TruncatedWorkspace = writeG5Workspace('truncated', g5TruncatedCompressed)
  const g5EmptyWorkspace = writeG5Workspace('empty-jsonl', g5EmptyCompressed)
  const g5NoFrameWorkspace = writeG5Workspace('no-frame', g5NoFrame)
  const g5NoSaveWorkspace = writeG5Workspace('no-save-plan', g5NoSaveCompressed)
  const g5ValidPrefix = zstdCompressSync(Buffer.from(JSON.stringify(g5Session) + '\n' + JSON.stringify(g5Header) + '\n', 'utf8'))
  const g5BadTail = writeG5Workspace('bad-tail-after-valid-frame', Buffer.concat([g5ValidPrefix, g5TruncatedCompressed]))
  for (const extra of [[], ['--messages']]) {
    const saved = runScript(STEP04, exactSessionArgs(g5BadTail, ...extra))
    check('S04 有效前缀之后坏尾帧不可报告为完整 ' + (extra[0] ?? 'summary'), saved.status === 1 && saved.stderr.includes('INCOMPLETE incomplete zstd frame at byte ') && !saved.stdout.includes('SESSION_META') && !saved.stdout.includes('tools.names='))
  }
  const g5Step05Valid = runScript(STEP05, exactSessionArgs(g5ValidWorkspace, '--compact'))
  check('G5 step05跨帧/skippable成功且物理行号准确', g5Step05Valid.status === 0 && g5Step05Valid.output.includes('L3 model=g5-model tools=0'), childDiagnostic(g5Step05Valid))
  const g5Step06Valid = runScript(STEP06, exactSessionArgs(g5ValidWorkspace))
  check('G5 step06跨帧/skippable成功且物理行号准确', g5Step06Valid.status === 0 && g5Step06Valid.output.includes('L3 HEADER model=g5-model'), childDiagnostic(g5Step06Valid))
  for (const [label, script] of [['step05', STEP05], ['step06', STEP06]]) {
    const bad = runScript(script, exactSessionArgs(g5BadWorkspace))
    check('G5 ' + label + '非空坏JSON退出非零且INCOMPLETE', bad.status !== 0 && bad.output.includes('INCOMPLETE'), childDiagnostic(bad))
    const invalid = runScript(script, exactSessionArgs(g5InvalidUtf8Workspace))
    check('G5 ' + label + '非法UTF8退出非零且INCOMPLETE', invalid.status !== 0 && invalid.output.includes('INCOMPLETE'), childDiagnostic(invalid))
    const truncated = runScript(script, exactSessionArgs(g5TruncatedWorkspace))
    check('G5 ' + label + '截断普通帧退出非零且INCOMPLETE', truncated.status !== 0 && truncated.output.includes('INCOMPLETE'), childDiagnostic(truncated))
  }
  for (const [label, script] of [['step05', STEP05], ['step06', STEP06]]) {
    const empty = runScript(script, exactSessionArgs(g5EmptyWorkspace))
    check('G5 ' + label + '无JSON记录不成功', empty.status !== 0 && empty.output.includes('INCOMPLETE'), childDiagnostic(empty))
    const noSave = runScript(script, exactSessionArgs(g5NoSaveWorkspace))
    check('G5 ' + label + '有效无save_plan日志不失败', noSave.status === 0, childDiagnostic(noSave))
  }
  const noFrame = runScript(STEP06, exactSessionArgs(g5NoFrameWorkspace))
  check('G5 step06无完整帧不成功', noFrame.status !== 0 && noFrame.output.includes('INCOMPLETE'), childDiagnostic(noFrame))

  const v4Workspace = join(sessionsRoot, 'v4-workspace')
  const mainDir = join(v4Workspace, 'main-v4')
  const childDir = join(v4Workspace, 'child-v4')
  const mainEvents = [
    session('main-v4'),
    { type: 'request/header', data: { header: { config: { provider: 'fixture-provider', model: 'fixture-model' }, tools: ['read'], system: 'fixture system' } } },
    { type: 'agent-preset', data: { name: 'fixture-preset', status: 'loaded' } },
    { type: 'plan/mode', data: { mode: 'continuable', plan: 'fixture-plan-data' } },
    call('subagent_plan', 'parent-plan-1', { prompt: 'delegate child-v4' }),
    result('parent-plan-1', false, 'child-v4'),
    call('save_plan', 'save-ok-1', { plan: 'ok', checklist: 'ok' }),
    result('save-ok-1', false, 'fixture save ok'),
    call('save_plan', 'save-error-1', { plan: 'error', checklist: 'error' }),
    result('save-error-1', true, 'fixture-error-text'),
    call('save_plan', 'save-dangling-1', { plan: 'pending' }),
  ]
  const childEvents = [
    session('child-v4', { parentSession: 'main-v4', origin: 'subagent', delegationDepth: 1 }),
    { type: 'plan/mode', data: { mode: 'continuable', plan: 'child-plan-data' } },
    descriptor(),
    { type: 'request/header', data: { header: { config: { provider: 'attempted-provider', model: 'attempted-model' } } } },
    { type: 'assistant/message', data: { message: { source: { kind: 'model', provider: 'openai-codex', model: 'gpt-5.6-sol' }, content: [{ type: 'text', text: 'fixture model output' }] } } },
    { type: 'user/message', data: { message: { source: { kind: 'user' }, content: [{ type: 'text', text: 'child prompt fixture-suffix' }] } } },
    ...['规划者(new-notice) 提供商:p 模型:m 推理等级:默认', '规划者(old-notice) 提供方:p 模型:m 推理等级:默认', 'not-a-dispatch 提供商:p'].map((text) => ({ type: 'user/message', data: { message: { source: { kind: 'plugin:dsh-extra-plan' }, content: [{ type: 'text', text }] } } })),
  ]
  writeSession(mainDir, SESSION_LOG_NAME, mainEvents)
  writeSession(childDir, SESSION_LOG_NAME, childEvents)

  for (const file of [join(mainDir, SESSION_LOG_NAME), join(childDir, SESSION_LOG_NAME)]) {
    const replay = replayJsonl(file)
    check('fixture 解压后 JSONL 全部可解析：' + file.split(/[\\/]/).slice(-2).join('/'), replay.frameCount > 0 && replay.rowCount > 0 && replay.invalid === 0, replayDiagnostic(replay))
  }
  check('fixture W路径不继承调用者DSH_HOME授权', previousDshHome === undefined || fixtureHome !== previousDshHome)
  check('fixture W路径不在调用者DSH_HOME下', previousDshHome === undefined || !fixtureHome.startsWith(previousDshHome))

  const step04Args = exactSessionArgs(mainDir)
  const step04FullArgs = exactSessionArgs(mainDir, '--full')
  const step04 = runScript(STEP04, step04Args)
  const step04Full = runScript(STEP04, step04FullArgs)
  check('step-04 compact/full均成功且full保留header原文', step04.status === 0 && step04Full.status === 0 && step04.output.includes('tools.names=') && step04Full.output.includes('header.tools=') && step04Full.output.length > step04.output.length)
  // S04 断言块（合成夹具）：并非整块都在 --messages 严格模式下跑——s04-main 用 --messages 验会话打印
  // （SESSION_META/HEADER/MESSAGE/INBOX_ONLY）与 seq 断档 INCOMPLETE，s04-catalog 走默认参数验 skill-catalog 归类，
  // writeS04HeaderCase 各案用 --messages 验工具面 S04-1/S04-2/S04-3/S04-4 与 request trace S04-5；其中 S04-1/2/3 的反例为保真断言。
  const s04Workspace = join(sessionsRoot, 's04-workspace')
  const s04StrictDir = join(s04Workspace, 's04-main')
  writeSession(s04StrictDir, SESSION_LOG_NAME, [
    { type: 'session', data: { id: 's04-main', version: 3, cwd: 'C:/fixture-cwd' }, seq: 1 },
    { type: 'request/header', data: { header: { config: { model: 's04-model' }, tools: ['read', 'pwsh'], system: 'fixture system' } }, seq: 2 },
    { type: 'system/message', data: { message: { id: 's04-sys', role: 'system', source: { kind: 'system-prompt' }, content: [{ type: 'text', text: 'Writing code for run_code fixture system prompt' }] } }, seq: 3 },
    { type: 'user/message', data: { message: { id: 's04-user', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 's04 user request' }] } }, seq: 4 },
    { type: ['user/message', 'agent/inbox/spliced'], data: { message: { id: 's04-inbox', role: 'tool', source: { kind: 'tool', callId: 's04-call' }, toolCallId: 's04-call', content: [{ type: 'text', text: 'inbox text' }] } }, seq: 5 },
  ])
  const s04Strict = runScript(STEP04, exactSessionArgs(s04StrictDir, '--messages'))
  check('S04 严格模式合规会话 exit0 且 SESSION_META/HEADER 字段齐全', s04Strict.status === 0 && s04Strict.output.includes('SESSION_META {"id":"s04-main","version":3,"cwd":"C:/fixture-cwd"}') && s04Strict.output.includes('HEADER line=2 seq=2 sessionId=s04-main version=3 cwd=C:/fixture-cwd toolNames=["read","pwsh"] toolCount=2'))
  check('S04 严格模式 MESSAGE 与 INBOX_ONLY 行齐全', s04Strict.output.includes('MESSAGE {') && s04Strict.output.includes('INBOX_ONLY {') && s04Strict.output.includes('"role":"system"') && s04Strict.output.includes('"inboxOnly":true'))
  const s04CatalogDir = join(s04Workspace, 's04-catalog')
  // 技能分类夹具：dsh-doc 是唯一创造类技能；agent-experience 与 office 是两项普通技能（普通项分类独立断言）。
  // 共享v4/序号/坏帧/普通项数据和期望不得改动。
  writeSession(s04CatalogDir, SESSION_LOG_NAME, [
    { type: 'session', data: { id: 's04-catalog', version: 1, cwd: 'C:/fixture-cwd' }, seq: 1 },
    { type: 'request/header', data: { header: { config: { model: 's04-model' }, tools: ['read'] } }, seq: 2 },
    { type: 'user/message', data: { message: { id: 's04-cat', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'catalog carrier', skillCatalog: { kind: 'skill-catalog', entries: [{ name: 'dsh-doc' }, { name: 'agent-experience' }, { name: 'office' }] } }] } }, seq: 3 },
  ])
  const s04Catalog = runScript(STEP04, exactSessionArgs(s04CatalogDir))
  const s04CatalogOutput = s04Catalog.output
  check('S04 skill-catalog 实际子命令保留三项原entries顺序', s04Catalog.status === 0 && s04CatalogOutput.includes('source.kind=skill-catalog entries=["dsh-doc","agent-experience","office"]'))
  check('S04 creative 分类独立只含dsh-doc且计数为1', s04Catalog.status === 0 && s04CatalogOutput.includes('creativeSkills=["dsh-doc"]') && s04CatalogOutput.includes('creativeCount=1'))
  check('S04 ordinary 分类独立保留agent-experience与office两项', s04Catalog.status === 0 && s04CatalogOutput.includes('ordinary=["agent-experience","office"]'))
  const s04SeqBadDir = join(s04Workspace, 's04-seq-bad')
  writeSession(s04SeqBadDir, SESSION_LOG_NAME, [
    { type: 'session', data: { id: 's04-seq-bad', version: 1, cwd: 'C:/fixture-cwd' }, seq: 1 },
    { type: 'request/header', data: { header: { config: { model: 's04-model' }, tools: ['read'] } }, seq: 3 },
  ])
  const s04SeqBad = runScript(STEP04, exactSessionArgs(s04SeqBadDir, '--messages'))
  check('S04 seq 断档被查获为 INCOMPLETE 且退出非零', s04SeqBad.status !== 0 && s04SeqBad.output.includes('INCOMPLETE') && s04SeqBad.output.includes('seq不连续'))
  const writeS04HeaderCase = (label, tools) => {
    const dir = join(s04Workspace, label)
    writeSession(dir, SESSION_LOG_NAME, [
      { type: 'session', data: { id: label, version: 1, cwd: 'C:/fixture-cwd' }, seq: 1 },
      { type: 'agent-preset/selected', data: { agentPreset: 'extra-plan-planner' }, seq: 2 },
      { type: 'request/header', data: { header: { config: { model: 's04-model' }, tools } }, seq: 3 },
    ])
    return runScript(STEP04, exactSessionArgs(dir, '--messages'))
  }
  const s04NoDup = writeS04HeaderCase('s04-nodup', ['read', 'pwsh'])
  const s04NoDupNamesMatch = s04NoDup.output.match(/toolNames=\[([^\]]*)\]/)
  const s04NoDupNames = s04NoDupNamesMatch === null ? [] : s04NoDupNamesMatch[1].split(',').map((s) => s.replace(/"/g, ''))
  check('S04-1 正例工具面非空且无重名', s04NoDup.status === 0 && s04NoDup.output.includes('toolNames=["read","pwsh"] toolCount=2') && new Set(s04NoDupNames).size === s04NoDupNames.length && s04NoDupNames.length === 2, String(s04NoDup.output).slice(0, 200))
  const s04Dup = writeS04HeaderCase('s04-dup', ['read', 'read'])
  checkFidelity('S04-1 反例重复工具名被如实呈现（保真断言，违规被如实打印，不构成规则通过）', s04Dup.status === 0 && s04Dup.output.includes('toolNames=["read","read"]') && s04Dup.output.includes('toolCount=2'), String(s04Dup.output).slice(0, 200))
  const s04PtcOk = writeS04HeaderCase('s04-ptc-ok', ['run_code'])
  check('S04-2 正例 PTC 载体面恰为 run_code', s04PtcOk.status === 0 && s04PtcOk.output.includes('toolNames=["run_code"] toolCount=1'))
  const s04PtcLeak = writeS04HeaderCase('s04-ptc-leak', ['run_code', 'pwsh'])
  checkFidelity('S04-2 反例 PTC 面泄漏 pwsh 被如实呈现（保真断言，违规被如实打印，不构成规则通过）', s04PtcLeak.status === 0 && s04PtcLeak.output.includes('toolNames=["run_code","pwsh"]'))
  const s04ReadonlyOk = writeS04HeaderCase('s04-readonly-ok', ['read'])
  check('S04-3 正例 planner 只读面不含写/控制工具', s04ReadonlyOk.status === 0 && s04ReadonlyOk.output.includes('toolNames=["read"]') && !s04ReadonlyOk.output.includes('"write"') && !s04ReadonlyOk.output.includes('"edit"') && !s04ReadonlyOk.output.includes('"send_message"') && !s04ReadonlyOk.output.includes('"subagent_plan"'))
  const s04ReadonlyWrite = writeS04HeaderCase('s04-readonly-write', ['read', 'write'])
  checkFidelity('S04-3 反例 planner 面含 write 被如实呈现（保真断言，违规被如实打印，不构成规则通过）', s04ReadonlyWrite.status === 0 && s04ReadonlyWrite.output.includes('toolNames=["read","write"]'))
  check('S04-4 正例 strict 会话工具面如实呈现且不越界', s04Strict.output.includes('toolNames=["read","pwsh"]') && !s04Strict.output.includes('"write"') && !s04Strict.output.includes('"glob"') && !s04Strict.output.includes('"web_search"'))
  mkdirSync(join(fixtureHome, 'traces'), { recursive: true })
  const s04TracePath = join(fixtureHome, 'traces', 's04-trace.json')
  writeFileSync(s04TracePath, JSON.stringify({ sessionId: 's04-main', requests: [{ sessionId: 's04-main', requestIndex: 0, tool: 'read', status: 'ok' }] }))
  const s04Trace = runScript(STEP04, exactSessionArgs(s04StrictDir, '--messages', '--request-trace', s04TracePath))
  check('S04-5 正例 request trace 全量归属 REQUEST_EXACT=true', s04Trace.status === 0 && s04Trace.output.includes('REQUEST_EXACT=true') && s04Trace.output.includes('"sessionId":"s04-main"') && s04Trace.output.includes('"requestIndex":0'))
  const s04TraceBadPath = join(fixtureHome, 'traces', 's04-trace-bad.json')
  writeFileSync(s04TraceBadPath, JSON.stringify({ sessionId: 's04-main', requests: [{ sessionId: 's04-main', requestIndex: 0 }, { sessionId: 'other-session', requestIndex: 1 }] }))
  const s04TraceBad = runScript(STEP04, exactSessionArgs(s04StrictDir, '--messages', '--request-trace', s04TraceBadPath))
  check('S04-5 反例 trace 错 SessionId 被拒为 INCOMPLETE 且退出非零', s04TraceBad.status !== 0 && s04TraceBad.output.includes('INCOMPLETE') && s04TraceBad.output.includes('trace存在错SessionId request'))

  const step05Args = exactSessionArgs(mainDir, '--compact')
  const step05FullArgs = exactSessionArgs(mainDir, '--output-mode', 'full')
  const step05 = runScript(STEP05, step05Args)
  const step05Full = runScript(STEP05, step05FullArgs)
  const step05SectionsOf = (text) => {
    const lines = String(text).split(/\r?\n/)
    const firstLine = (predicate) => lines.find(predicate) ?? null
    const presetHeader = firstLine((line) => line.startsWith('--- agent-preset 相关事件'))
    const planHeader = firstLine((line) => line.startsWith('--- plan/mode 事件'))
    const compactPresetCount = presetHeader === null ? NaN : Number(/^--- agent-preset 相关事件 count=(\d+) ---$/.exec(presetHeader)?.[1])
    const compactPlanCount = planHeader === null ? NaN : Number(/^--- plan\/mode 事件 count=(\d+) ---$/.exec(planHeader)?.[1])
    return {
      types: firstLine((line) => line.startsWith('事件类型计数： ')),
      presetCount: compactPresetCount,
      planCount: compactPlanCount,
      headers: outputSectionLines(text, '--- request/header 摘要 ---'),
      presetLines: outputSectionLines(text, '--- agent-preset 相关事件'),
      planLines: outputSectionLines(text, '--- plan/mode 事件'),
    }
  }
  const step05CompactSections = step05SectionsOf(step05.output)
  const step05FullSections = step05SectionsOf(step05Full.output)
  const compactStats = { types: step05CompactSections.types, presetCount: step05CompactSections.presetCount, planCount: step05CompactSections.planCount, headers: step05CompactSections.headers }
  const fullStats = { types: step05FullSections.types, presetCount: step05FullSections.presetLines?.length, planCount: step05FullSections.planLines?.length, headers: step05FullSections.headers }
  check('step-05 compact/full统计一致且full保留data', step05.status === 0 && step05Full.status === 0 && step05.output.includes('事件类型计数：') && step05.output.includes('summary=') && step05Full.output.includes('--- agent-preset 相关事件 ---') && step05Full.output.includes('fixture-plan-data') && compactStats.types !== null && fullStats.types !== null && Number.isInteger(compactStats.presetCount) && Number.isInteger(fullStats.presetCount) && Number.isInteger(compactStats.planCount) && Number.isInteger(fullStats.planCount) && JSON.stringify(compactStats) === JSON.stringify(fullStats), JSON.stringify({ compact: compactStats, full: fullStats }))
  // S05 断言块（合成夹具）：S05-1/3/4/5。
  const s05Workspace = join(sessionsRoot, 's05-workspace')
  const s05MainDir = join(s05Workspace, 's05-main')
  writeSession(s05MainDir, SESSION_LOG_NAME, [
    session('s05-main'),
    { type: 'request/header', data: { header: { config: { model: 'fixture-model' }, tools: ['read', 'pwsh'] } } },
    { type: 'agent-preset/selected', data: { agentPreset: 'extra-plan-planner' } },
    { type: 'plan/mode', data: { mode: 'continuable', plan: 's05-plan-data' } },
  ])
  const s05 = runScript(STEP05, exactSessionArgs(s05MainDir, '--compact'))
  const s05Full = runScript(STEP05, exactSessionArgs(s05MainDir, '--output-mode', 'full'))
  check('S05-1/S05-5 合规会话 exit0 无 INCOMPLETE 且事件计数齐全', s05.status === 0 && !s05.output.includes('INCOMPLETE') && s05.output.includes('"request/header":1') && s05.output.includes('"agent-preset/selected":1') && s05.output.includes('"plan/mode":1'))
  check('S05-3 正例 header model 非空且工具数大于 0', s05.output.includes('L2 model=fixture-model tools=2'))
  check('S05-4 正例 preset 值合法且主会话恰一条 selected', s05.output.includes('--- agent-preset 相关事件 count=1 ---') && s05Full.output.includes('"agentPreset":"extra-plan-planner"'))
  check('S05 补充 plan/mode 计数与 summary 可见', s05.output.includes('--- plan/mode 事件 count=1 ---') && s05.output.includes('summary='))
  const s05BadDir = join(s05Workspace, 's05-bad')
  writeSession(s05BadDir, SESSION_LOG_NAME, [
    session('s05-bad'),
    { type: 'request/header', data: { header: { tools: ['read'] } } },
    { type: 'agent-preset/selected', data: { agentPreset: 'extra-plan-planner-evil' } },
  ])
  const s05Bad = runScript(STEP05, exactSessionArgs(s05BadDir, '--compact'))
  const s05BadFull = runScript(STEP05, exactSessionArgs(s05BadDir, '--output-mode', 'full'))
  checkFidelity('S05-3 反例 model 缺失如实呈现 model=undefined（保真断言，如实呈现，不构成规则通过）', s05Bad.status === 0 && s05Bad.output.includes('L2 model=undefined tools=1'))
  checkFidelity('S05-4 反例未知 preset id 被如实呈现（保真断言，违规被如实打印，不构成规则通过）', s05BadFull.status === 0 && s05BadFull.output.includes('"agentPreset":"extra-plan-planner-evil"'))

  const step07SelectionArgs = idSessionArgs('main-v4', v4Workspace, '--discover-children')
  const step07MissingSession = runScript(STEP07, ['--full'], { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  const step07MissingSuffix = runScript(STEP07, [...step07SelectionArgs, '--full'])
  check('step-07 无显式会话选择按新合同NOT-RUN且exit0', step07MissingSession.status === 0 && step07MissingSession.output.includes('NOT-RUN'))
  check('step-07 显式会话但缺PLANNER_PROMPT_SUFFIX为输入错误', step07MissingSuffix.status !== 0 && step07MissingSuffix.output.includes('必须显式设置 PLANNER_PROMPT_SUFFIX'))

  const step07 = runScript(STEP07, step07SelectionArgs, { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  check('step-07 v4 fixture 退出码为 0', step07.status === 0, String(step07.status))
  check('step-07 输出父工具关联 subagent_plan complete=yes', step07.output.includes('父工具关联：subagent_plan') && step07.output.includes('complete=yes'))
  check('step-07 输出 role=pro规划', step07.output.includes('role=pro规划') && !step07.output.includes('role-evidence-insufficient'))
  check('step-07 输出 suffix verified-injection', step07.output.includes('suffix判定=verified-injection') && !step07.output.includes('suffix判定=content-only'))
  check('step-07 保留 actual provenance 分栏', step07.output.includes('actual provenance source.kind=model provider=openai-codex model=gpt-5.6-sol'))
  const step07Verbose = runScript(STEP07, [...step07SelectionArgs, '--verbose'], { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  const step07Full = runScript(STEP07, [...step07SelectionArgs, '--full'], { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  check('step-07 compact/verbose/full 退出码与核心字段一致', step07.status === 0 && step07Verbose.status === 0 && step07Full.status === 0 && step07Verbose.output.includes('suffix判定=verified-injection') && step07Full.output.includes('suffix判定=verified-injection') && step07Full.output.includes('assistant/message event（完整）='))
  check('step-07 A45 计入两条新旧通知，排除仅有一个标记的插件消息', step07.output.includes('A45 dispatchNotice index count=2') && step07Full.output.includes('规划者(new-notice) 提供商:') && step07Full.output.includes('规划者(old-notice) 提供方:') && !step07Full.output.includes('not-a-dispatch'))
  check('step-07 compact 不嵌完整事件且显著小于full', !step07.output.includes('assistant/message event（完整）=') && !step07.output.includes('arguments（完整）=') && step07.output.length < step07Full.output.length)
  const step07Raw = writeRawEvidence({ directory: v4EvidenceRoot, baseName: 'step07', stdout: step07.stdout, stderr: step07.stderr })
  checkRawEvidence('step-07 摘要raw', step07Raw, step07.stdout, step07.stderr)
  check('step-07 raw保留status/error/argv关联', step07.status === 0 && step07.signal === null && step07.error === undefined && Array.isArray(step07.argv) && step07.argv.includes(STEP07))

  const s07LinesOf = (text) => String(text).split(/\r?\n/).filter((line) => line.startsWith('S07-3 '))
  const s07NotRunZero = (lines) => lines.length === 2 && lines[0].includes('NOT-RUN') && lines[0].includes('受检样本=0；verified-injection=0；互斥违例=0') && !lines[0].includes('成立=PASS') && lines[1].includes('NOT-RUN') && lines[1].includes('可定档样本=0；不一致=0') && !lines[1].includes('一致=PASS')
  const fixtureProofDir = join(v4EvidenceRoot, 'fixture-proof')
  mkdirSync(fixtureProofDir, { recursive: true })
  const fixtureProofs = []
  const saveFixtureProof = (label, directory) => {
    const source = join(directory, SESSION_LOG_NAME)
    const compressed = join(fixtureProofDir, label + '.session.v4.jsonl.zstd')
    const decoded = join(fixtureProofDir, label + '.decoded.json')
    copyFileSync(source, compressed)
    const rows = Array.from(decodedJsonlLines(readFileSync(source))).map((row) => ({ lineNo: row.lineNo, line: row.line }))
    writeFileSync(decoded, JSON.stringify({ label, compressed, rows }, null, 2) + '\n')
    fixtureProofs.push({ label, compressed, decoded })
  }
  const saveFixtureMapping = (subprocesses) => {
    writeFileSync(join(fixtureProofDir, 'subprocess-mapping.json'), JSON.stringify({
      fixtures: fixtureProofs,
      subprocesses: subprocesses.map(({ label, script, outcome }) => ({ label, script, scriptArgv: outcome.scriptArgv, argv: outcome.argv, status: outcome.status, signal: outcome.signal, error: outcome.error ?? null, raw: outcome.raw })),
    }, null, 2) + '\n')
  }
  const s07ParentOnlyDir = join(v4Workspace, 's07-parent-only')
  writeSession(s07ParentOnlyDir, SESSION_LOG_NAME, [
    session('s07-parent-only'),
    call('subagent_plan', 's07-parent-only-call', { prompt: 'parent-only fixture' }),
    result('s07-parent-only-call', false, 's07-child-never-created'),
  ])
  saveFixtureProof('s07-parent-only', s07ParentOnlyDir)
  const s07ParentOnly = runScript(STEP07, idSessionArgs('s07-parent-only', v4Workspace, '--discover-children'), { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  check('S07-3 仅父会话两条均NOT-RUN且计数为零', s07ParentOnly.status === 0 && s07ParentOnly.output.includes('直接 child=0') && s07NotRunZero(s07LinesOf(s07ParentOnly.output)))

  const s07NoSampleParentDir = join(v4Workspace, 's07-no-sample-parent')
  const s07NoSampleChildDir = join(v4Workspace, 's07-no-sample-child')
  writeSession(s07NoSampleParentDir, SESSION_LOG_NAME, [
    session('s07-no-sample-parent'),
    call('subagent_plan', 's07-no-sample-call', { prompt: 's07 no sample' }),
    result('s07-no-sample-call', false, 's07-no-sample-child'),
  ])
  writeSession(s07NoSampleChildDir, SESSION_LOG_NAME, [
    session('s07-no-sample-child', { parentSession: 's07-no-sample-parent', origin: 'subagent', delegationDepth: 1 }),
    descriptor(),
  ])
  saveFixtureProof('s07-no-sample-parent', s07NoSampleParentDir)
  saveFixtureProof('s07-no-sample-child', s07NoSampleChildDir)
  const s07NoSample = runScript(STEP07, idSessionArgs('s07-no-sample-parent', v4Workspace, '--discover-children'), { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  check('S07-3 无可定档子会话两条均NOT-RUN且计数为零', s07NoSample.status === 0 && s07NoSample.output.includes('child ID=s07-no-sample-child') && s07NotRunZero(s07LinesOf(s07NoSample.output)))

  const s07LegalParentDir = join(v4Workspace, 's07-legal-parent')
  const s07LegalChildDir = join(v4Workspace, 's07-legal-child')
  writeSession(s07LegalParentDir, SESSION_LOG_NAME, [
    session('s07-legal-parent'),
    call('subagent_plan', 's07-legal-call', { prompt: 'delegate legal child' }),
    result('s07-legal-call', false, 's07-legal-child'),
  ])
  const s07BudgetFragments = [
    '本轮探查预算上限为 12 次',
    '本轮探查预算上限为 16 次工具调用',
    '本轮探查预算上限为 18 次工具调用。探查时先核对线索（系统会自动检测未探查项）',
    '探查预算已耗尽（本轮已用 18/18）：输出「申请继续探查：<待查项> — <原因>」。探查完成则直接调用 save_plan 落盘。',
    '探查预算已耗尽（本轮已用 12/12）。如探查完成则直接调用 save_plan 落盘；如需继续探查，输出「申请继续探查：<待查项> — <原因>」，主会话将转交用户审批',
  ]
  const s07BudgetWhitelist = '预算耗尽后 run_code 仅可调用 save_plan/edit_plan_draft，其他工具均不放行'
  writeSession(s07LegalChildDir, SESSION_LOG_NAME, [
    session('s07-legal-child', { parentSession: 's07-legal-parent', origin: 'subagent', delegationDepth: 1 }),
    descriptor(),
    { type: 'request/header', data: { header: { config: { provider: 'fixture-provider', model: 'fixture-model' } } } },
    { type: 'assistant/message', data: { message: { source: { kind: 'model', provider: 'fixture-provider', model: 'fixture-model' }, content: [{ type: 'text', text: 'fixture legal model output' }] } } },
    { type: 'user/message', data: { message: { source: { kind: 'user' }, content: [{ type: 'text', text: [
      'legal child',
      ...s07BudgetFragments.slice(0, -1),
      s07BudgetFragments.at(-1) + ' ' + s07BudgetWhitelist,
      'fixture-suffix',
    ].join('\r\n') }] } } },
  ])
  saveFixtureProof('s07-legal-parent', s07LegalParentDir)
  saveFixtureProof('s07-legal-child', s07LegalChildDir)
  const s07Legal = runScript(STEP07, idSessionArgs('s07-legal-parent', v4Workspace, '--discover-children'), { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  const s07LegalLines = s07LinesOf(s07Legal.output)
  check('S07-3 合法样本两条PASS且受检数量与互斥/一致计数精确', s07Legal.status === 0 && s07Legal.output.includes('suffix判定=verified-injection') && s07LegalLines.length === 2 && s07LegalLines[0].includes('成立=PASS（受检 child=1；verified-injection=1；互斥违例=0）') && s07LegalLines[1].includes('一致=PASS（可定档 child=1；content-only=0；父含 suffix=0；不一致=0）'))

  const s07BudgetArgs = idSessionArgs('s07-legal-parent', v4Workspace, '--discover-children')
  const s07BudgetFull = runScript(STEP07, [...s07BudgetArgs, '--full'], { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  const s07BudgetHeading = 'budgetNotice fragment（完整；not suffix）\n'
  const s07BudgetIndex = s07BudgetFull.output.split('--- budgetNotice（索引与完整文本；not suffix） ---\n')[1]?.split('--- planner user/agent-message（')[0] ?? ''
  check('S07 预算新旧片段完整识别且不截取白名单或额外引导', s07BudgetFull.status === 0 && countOf(s07BudgetIndex, s07BudgetHeading) === s07BudgetFragments.length && s07BudgetFragments.every((fragment) => s07BudgetIndex.includes(s07BudgetHeading + fragment + '\n')) && s07BudgetFull.output.includes('suffix判定=verified-injection'))
  const s07BudgetOnlySuffix = runScript(STEP07, s07BudgetArgs, { PLANNER_PROMPT_SUFFIX: '主会话将转交用户审批' })
  check('S07 预算片段中的文字不误判为额外引导', s07BudgetOnlySuffix.status === 0 && s07BudgetOnlySuffix.output.includes('suffix判定=absent') && !s07BudgetOnlySuffix.output.includes('suffix判定=verified-injection'))

  const batch05Env = { PLANNER_PROMPT_SUFFIX: 'batch05-fixture-suffix' }
  const batch05NoDiscovery = runScript(STEP07, idSessionArgs('s07-parent-only', v4Workspace), { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  check('第五批 S07 无发现与已发现零 child 口径不同', batch05NoDiscovery.status === 0 && s07ParentOnly.status === 0 && batch05NoDiscovery.stdout.includes('直接 child=0；discovery=not-run') && s07ParentOnly.stdout.includes('直接 child=0；discovery=executed'))

  const batch05MissingScope = join(sessionsRoot, 'b05-missing-head-scope')
  const batch05MissingDir = join(batch05MissingScope, 'b05-missing-head')
  writeSession(batch05MissingDir, SESSION_LOG_NAME, [call('subagent_plan', 'no-session-head', { prompt: 'valid JSON, not a session head' })])
  saveFixtureProof('b05-missing-head', batch05MissingDir)
  const batch05Missing = runScript(STEP07, idSessionArgs('b05-missing-head', batch05MissingScope), batch05Env)
  check('第五批 S07 纯合法 JSON 缺 session 头仍 INCOMPLETE 且不定档', batch05Missing.status === 1 && batch05Missing.stderr.includes('INCOMPLETE 主会话缺少 session 头：b05-missing-head') && !batch05Missing.stdout.includes('suffix判定='), batch05Missing.output)

  const batch05Scope = join(sessionsRoot, 'b05-mixed-scope')
  const batch05Parent = 'b05-mixed-parent'
  const batch05Ids = ['b05-clean-child', 'b05-parent-suffix-child', 'b05-guidance-child']
  const batch05ParentDir = join(batch05Scope, batch05Parent)
  writeSession(batch05ParentDir, SESSION_LOG_NAME, [session(batch05Parent), ...batch05Ids.flatMap((id, index) => [
    call('subagent_plan', 'b05-mixed-' + index, { prompt: index === 1 ? 'user supplied batch05-fixture-suffix' : 'child request', description: index === 0 ? 'description only batch05-fixture-suffix' : 'fixture description' }),
    result('b05-mixed-' + index, false, id),
  ])])
  const batch05User = (text) => ({ type: 'user/message', data: { message: { source: { kind: 'user' }, content: [{ type: 'text', text }] } } })
  const batch05Guidance = 'Your parent agent id is synthetic-parent batch05-fixture-suffix'
  const batch05LongProvider = 'b05-provider-' + 'x'.repeat(1500)
  const batch05Route = (provider, model) => ({ type: 'request/header', data: { config: { provider, model } } })
  saveFixtureProof(batch05Parent, batch05ParentDir)
  for (const [index, id] of batch05Ids.entries()) {
    const directory = join(batch05Scope, id)
    writeSession(directory, SESSION_LOG_NAME, [
      session(id, { parentSession: batch05Parent, origin: 'subagent', delegationDepth: 1 }), descriptor(),
      ...(index === 0 ? [batch05Route(batch05LongProvider, 'b05-long-model'), ...Array.from({ length: 220 }, (_, n) => batch05Route('b05-provider', 'event-' + n))] : []),
      batch05User(index === 2 ? batch05Guidance : 'child text batch05-fixture-suffix'),
    ])
    saveFixtureProof(id, directory)
  }
  const batch05MixedArgs = idSessionArgs(batch05Parent, batch05Scope, '--discover-children')
  const batch05Mixed = [[], ['--verbose'], ['--full']].map((flags) => runScript(STEP07, [...batch05MixedArgs, ...flags], batch05Env))
  const batch05Summary = (outcome) => outcome.stdout.split(/\r?\n/).find((line) => line.startsWith('A43 suffix summary: '))
  const batch05Full = batch05Mixed[2]
  const batch05Index = batch05Full.stdout.split(/\r?\n/).filter((line) => /^(SESSION_ID|PLANNER_PROMPT_SUFFIX|定位结果|A42|A43|child谱系|父工具关联：|suffix判定=|模型证据等级=|事件类型计数：|INCOMPLETE|NOT-RUN|输入错误|未找到|未发现|仅支持 v4|L\d+ (REQUEST|CONTEXT|MODEL|ASSISTANT|first planner|PLANNER-MESSAGE)|REQUEST_EXACT=|HEADER line=|S07-3)/.test(line))
  check('第五批 S07 仅宿主引导不定档、父 prompt-only 且两种受检分母精确', batch05Mixed.every((outcome) => {
    const lines = s07LinesOf(outcome.stdout)
    const summary = batch05Summary(outcome) ?? ''
    return outcome.status === 0 && lines.length === 2 && lines[0].includes('成立=PASS（受检 child=1；verified-injection=1；互斥违例=0）')
      && lines[1].includes('一致=PASS（可定档 child=2；content-only=1；父含 suffix=1；不一致=0）')
      && ['"verified-injection":1', '"content-only":1', '"attempted-only":1'].every((needle) => summary.includes(needle))
  }), batch05Mixed.map((outcome) => [outcome.status, batch05Summary(outcome), s07LinesOf(outcome.stdout)]))
  const [batch05Compact] = batch05Mixed
  const batch05CompactLines = batch05Compact.stdout.trimEnd().split(/\r?\n/)
  check('第五批 S07 compact 限量限行且保留 full 原文、关键结论在一键窗口内', batch05Index.length > 120 && batch05Index.slice(0, 120).includes(batch05Summary(batch05Full))
    && s07LinesOf(batch05Full.stdout).every((line) => batch05Index.slice(0, 120).includes(line))
    && countOf(batch05Compact.stdout, 'OUTPUT-LIMIT:') === 1 && batch05CompactLines.length <= 211
    && batch05CompactLines.every((line) => line.length <= 1000) && !batch05Compact.stdout.includes(batch05LongProvider)
    && batch05Full.stdout.includes(batch05LongProvider) && countOf(batch05Full.stdout, batch05Guidance) === 1)

  const s07BadLogDir = join(v4Workspace, 's07-bad-log')
  const s07BadLogText = [JSON.stringify(session('s07-bad-log')), '{"type":"broken"'].join('\n') + '\n'
  mkdirSync(s07BadLogDir, { recursive: true })
  writeFileSync(join(s07BadLogDir, SESSION_LOG_NAME), zstdCompressSync(Buffer.from(s07BadLogText, 'utf8')))
  saveFixtureProof('s07-bad-log', s07BadLogDir)
  const s07BadLog = runScript(STEP07, idSessionArgs('s07-bad-log', v4Workspace, '--discover-children'), { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  check('S07-3 坏日志两条均NOT-RUN且零计数并保持INCOMPLETE/非零', s07BadLog.status !== 0 && s07BadLog.output.includes('INCOMPLETE') && s07BadLog.output.includes('JSON解析失败') && s07NotRunZero(s07LinesOf(s07BadLog.output)))

  const step06 = runScript(STEP06, exactSessionArgs(mainDir))
  check('step-06 v4 fixture 退出码为 0', step06.status === 0, String(step06.status))
  check('step-06 错误文本恰展示一次', countOf(step06.output, 'TOOL-ERROR') === 1 && countOf(step06.output, 'fixture-error-text') === 1)
  check('step-06 成功 result 不产生 TOOL-ERROR', !step06.output.includes('TOOL-ERROR fixture save ok'))
  // S06 断言块（合成夹具）：S06-1/2/3、PowerShell/Bash 与 retry/error/failed 分支覆盖。
  const s06Workspace = join(sessionsRoot, 's06-workspace')
  // 夹具拒因改为手写常量：S06-2/S06-3 的期望值来源与被测实现（lib/gate-decisions.js）互相独立，
  // 生产侧改词不会再带着期望值一起漂移。实况与手写常量的差异由下方规约锁断言暴露为失败。
  const pwshRejectText = '规划子代理只读：pwsh 仅限只读探查命令，禁止创建/修改/删除文件；触发依据：pwsh PWSH_MUTATION'
  const reviewerRejectText = '验收复核者只读：验收复核不修改任何文件，write/edit 一律禁止（工具目录判定）'
  const pwshRejectActual = shellMutationReason('planner', { name: 'pwsh', arguments: { command: 'git add fixture.txt' } })
  const reviewerRejectActual = childReadonlyGateReason({ name: 'write', arguments: { file: 'a.txt', text: 'x' } }, false)
  check('S06 规约锁：手写拒因常量与 gate-decisions 实际输出逐字一致（期望值不由被测实现生成）', pwshRejectActual === pwshRejectText && reviewerRejectActual === reviewerRejectText, JSON.stringify({ pwshActual: pwshRejectActual, pwshExpected: pwshRejectText, reviewerActual: reviewerRejectActual, reviewerExpected: reviewerRejectText }))
  const s06PlannerDir = join(s06Workspace, 's06-planner')
  writeSession(s06PlannerDir, SESSION_LOG_NAME, [
    session('s06-planner'),
    call('pwsh', 's06-pwsh-1', { command: 'git add fixture.txt' }),
    result('s06-pwsh-1', true, pwshRejectText),
    call('save_plan', 's06-save-1', { plan: 'ok' }),
    result('s06-save-1', true, 'fixture-ordinary-error'),
    { type: 'agent/retry', data: { note: 'fixture retry event' } },
  ])
  const s06Planner = runScript(STEP06, exactSessionArgs(s06PlannerDir))
  check('S06 pwsh 分支 PWSH-CALL 打印命令原文', s06Planner.status === 0 && s06Planner.output.includes('PWSH-CALL git add fixture.txt'))
  check('S06 retry/error/failed 分支 EVENT 行打印', s06Planner.output.includes('EVENT[agent/retry]'))
  check('S06-1 门禁族与普通工具错各一条 TOOL-ERROR 且文本可见', countOf(s06Planner.output, 'TOOL-ERROR') === 2 && s06Planner.output.includes(pwshRejectText) && s06Planner.output.includes('fixture-ordinary-error'), String(s06Planner.output).slice(0, 200))
  check('S06-2 正例只读角色 shell 写命令必被拒', s06Planner.output.includes(pwshRejectText) && s06Planner.output.includes('PWSH-CALL git add fixture.txt'), String(s06Planner.output).slice(0, 200))
  const s06LeakDir = join(s06Workspace, 's06-leak')
  writeSession(s06LeakDir, SESSION_LOG_NAME, [
    session('s06-leak'),
    { type: 'agent-preset/selected', data: { agentPreset: 'extra-plan-planner' } },
    call('pwsh', 's06-leak-1', { command: 'git commit -m leak' }),
    result('s06-leak-1', false, 'command ok'),
  ])
  const s06Leak = runScript(STEP06, exactSessionArgs(s06LeakDir))
  checkFidelity('S06-2 反例越权写成功如实呈现且不产生拒句（保真断言，违规被如实打印，不构成规则通过）', s06Leak.status === 0 && s06Leak.output.includes('PWSH-CALL git commit -m leak') && countOf(s06Leak.output, 'TOOL-ERROR') === 0)
  const s06ReviewerDir = join(s06Workspace, 's06-reviewer')
  writeSession(s06ReviewerDir, SESSION_LOG_NAME, [
    session('s06-reviewer'),
    { type: 'agent-preset/selected', data: { agentPreset: 'extra-plan-reviewer' } },
    call('write', 's06-write-1', { file: 'a.txt', text: 'x' }),
    result('s06-write-1', true, reviewerRejectText),
  ])
  const s06Reviewer = runScript(STEP06, exactSessionArgs(s06ReviewerDir))
  check('S06-3 正例 reviewer write 必被拒', s06Reviewer.output.includes(reviewerRejectText) && countOf(s06Reviewer.output, 'TOOL-ERROR') === 1, String(s06Reviewer.output).slice(0, 200))

  const s06PureNonEventDir = join(s06Workspace, 's06-pure-non-event')
  const s06PureNonEventValues = [{ fixture: 'pure-non-event' }, 'fixture scalar', 7, null, true]
  const s06PureNonEventText = s06PureNonEventValues.map((value) => JSON.stringify(value)).join('\n') + '\n'
  mkdirSync(s06PureNonEventDir, { recursive: true })
  writeFileSync(join(s06PureNonEventDir, SESSION_LOG_NAME), zstdCompressSync(Buffer.from(s06PureNonEventText, 'utf8')))
  saveFixtureProof('s06-pure-non-event', s06PureNonEventDir)
  const s06PureNonEventReplay = replayJsonl(join(s06PureNonEventDir, SESSION_LOG_NAME))
  const s06PureNonEvent05 = runScript(STEP05, exactSessionArgs(s06PureNonEventDir))
  const s06PureNonEvent06 = runScript(STEP06, exactSessionArgs(s06PureNonEventDir))
  check('S06 纯非事件JSON回放行数且全部可JSON.parse', s06PureNonEventReplay.rowCount === s06PureNonEventValues.length && s06PureNonEventReplay.invalid === 0, replayDiagnostic(s06PureNonEventReplay))
  check('S06 纯非事件JSON step05 INCOMPLETE且报invalid event structure', s06PureNonEvent05.status !== 0 && s06PureNonEvent05.output.includes('INCOMPLETE') && s06PureNonEvent05.output.includes('invalid event structure'), childDiagnostic(s06PureNonEvent05))
  check('S06 纯非事件JSON step06 INCOMPLETE且报invalid event structure', s06PureNonEvent06.status !== 0 && s06PureNonEvent06.output.includes('INCOMPLETE') && s06PureNonEvent06.output.includes('invalid event structure'), childDiagnostic(s06PureNonEvent06))

  const s06MixedDir = join(s06Workspace, 's06-mixed-bad-row')
  const s06MixedText = [
    JSON.stringify(session('s06-mixed-bad-row')),
    JSON.stringify({ type: 'request/header', data: { header: { config: { model: 's06-mixed-model' }, tools: ['read'] } } }),
    '{"bad":',
    JSON.stringify({ fixture: 'mixed-non-event' }),
    JSON.stringify(result('s06-mixed-result', true, 's06-mixed-error')),
  ].join('\n') + '\n'
  mkdirSync(s06MixedDir, { recursive: true })
  writeFileSync(join(s06MixedDir, SESSION_LOG_NAME), zstdCompressSync(Buffer.from(s06MixedText, 'utf8')))
  saveFixtureProof('s06-mixed-bad-row', s06MixedDir)
  const s06MixedReplay = replayJsonl(join(s06MixedDir, SESSION_LOG_NAME))
  const s06Mixed05 = runScript(STEP05, exactSessionArgs(s06MixedDir))
  const s06Mixed06 = runScript(STEP06, exactSessionArgs(s06MixedDir))
  check('S06 混合坏行回放5行1坏JSON', s06MixedReplay.rowCount === 5 && s06MixedReplay.invalid === 1, replayDiagnostic(s06MixedReplay))
  check('S06 混合坏行 step05 INCOMPLETE/非零、区分两种坏行并保留后续摘要', s06Mixed05.status !== 0 && s06Mixed05.output.includes('INCOMPLETE') && s06Mixed05.output.includes('invalid JSON') && s06Mixed05.output.includes('invalid event structure') && s06Mixed05.output.includes('L2 model=s06-mixed-model tools=1') && s06Mixed05.output.includes('"tool/result":1'), childDiagnostic(s06Mixed05))
  check('S06 混合坏行 step06 INCOMPLETE/非零、区分两种坏行并保留后续结果', s06Mixed06.status !== 0 && s06Mixed06.output.includes('INCOMPLETE') && s06Mixed06.output.includes('invalid JSON') && s06Mixed06.output.includes('invalid event structure') && s06Mixed06.output.includes('L2 HEADER model=s06-mixed-model effort=- tools=1') && s06Mixed06.output.includes('L5 TOOL-ERROR s06-mixed-error') && countOf(s06Mixed06.output, 'TOOL-ERROR') === 1, childDiagnostic(s06Mixed06))

  const s06CompoundResult = (callId, isError, text, sourceCallId = callId) => ({
    type: ['tool/result', 'agent/inbox/spliced'],
    data: { message: { id: 'result-' + callId, role: 'tool', source: { kind: 'tool', callId: sourceCallId }, toolCallId: callId, isError, content: [{ type: 'text', text }] } },
  })
  const s06BashDir = join(s06Workspace, 's06-bash')
  const longBashCommand = 'printf %s ' + 'x'.repeat(230)
  const longBashId = 's06-bash-' + 'i'.repeat(125)
  const longBashError = 'fixture Bash failure ' + 'e'.repeat(270)
  const compoundBashCall = (callId, args) => ({ type: ['tool/call', 'agent/inbox/spliced'], data: { name: 'bash', callId, arguments: JSON.stringify(args) } })
  writeSession(s06BashDir, SESSION_LOG_NAME, [
    session('s06-bash'),
    call('bash', 's06-bash-ordinary', { command: 'pwd' }),
    result('s06-bash-ordinary', false, 'fixture Bash success'),
    compoundBashCall(longBashId, { command: longBashCommand }),
    s06CompoundResult(longBashId, true, longBashError),
    compoundBashCall('s06-bash-missing-command', {}),
    compoundBashCall('s06-bash-nonstring-command', { command: 17 }),
  ])
  saveFixtureProof('s06-bash', s06BashDir)
  const s06Bash = runScript(STEP06, exactSessionArgs(s06BashDir))
  const bashRows = s06Bash.stdout.split(/\r?\n/).map((line) => line.replace(/^L\d+ /, '')).filter((line) => /^(BASH-CALL|PWSH-CALL|TOOL-ERROR|RESULT-ID) /.test(line))
  const expectedBashRows = [
    'BASH-CALL pwd callId=s06-bash-ordinary',
    'BASH-CALL ' + longBashCommand.slice(0, 220) + '… callId=' + longBashId.slice(0, 120) + '…',
    'TOOL-ERROR ' + longBashError.slice(0, 260) + '…',
    'RESULT-ID ' + longBashId.slice(0, 120) + '…',
  ]
  check('S06 Bash 普通/复合调用、成功/失败结果和截断按 callId 精确对应，畸形复合命令不输出', s06Bash.status === 0 && !s06Bash.output.includes('INCOMPLETE') && JSON.stringify(bashRows) === JSON.stringify(expectedBashRows), childDiagnostic(s06Bash))

  const s06CompoundDir = join(s06Workspace, 's06-compound-results')
  writeSession(s06CompoundDir, SESSION_LOG_NAME, [
    session('s06-compound-results'),
    { type: 'request/header', data: { header: { config: { model: 's06-compound-model' }, tools: [] } } },
    s06CompoundResult('s06-compound-error', true, 's06-compound-error'),
    s06CompoundResult('s06-compound-ok', false, 's06-compound-ok'),
  ])
  saveFixtureProof('s06-compound-results', s06CompoundDir)
  const s06Compound05 = runScript(STEP05, exactSessionArgs(s06CompoundDir))
  const s06Compound06 = runScript(STEP06, exactSessionArgs(s06CompoundDir))
  check('S06 复合tool/result错误与非错误均保留且无结构错误', s06Compound05.status === 0 && !s06Compound05.output.includes('INCOMPLETE') && s06Compound05.output.includes('"tool/result":2') && s06Compound05.output.includes('"agent/inbox/spliced":2'))
  check('S06 复合tool/result仅错误项产生一次诊断', s06Compound06.status === 0 && s06Compound06.output.includes('TOOL-ERROR s06-compound-error') && countOf(s06Compound06.output, 'TOOL-ERROR') === 1 && !s06Compound06.output.includes('TOOL-ERROR s06-compound-ok'))
  const g2SourceFiles = [STEP05, STEP06, fileURLToPath(import.meta.url)]
  const g2SourceSha256Before = Object.fromEntries(g2SourceFiles.map((file) => [file, sha256Text(readFileSync(file, 'utf8'))]))

  const s06CompoundIdentityDir = join(s06Workspace, 's06-compound-identity')
  writeSession(s06CompoundIdentityDir, SESSION_LOG_NAME, [
    session('s06-compound-identity'),
    { type: 'request/header', data: { header: { config: { model: 's06-identity-model' }, tools: [] } } },
    s06CompoundResult('s06-identity-error', true, 's06-identity-error'),
    s06CompoundResult('s06-identity-ok', false, 's06-identity-ok'),
    s06CompoundResult('s06-identity-mismatch', true, 's06-identity-mismatch', 's06-identity-other'),
  ])
  saveFixtureProof('s06-compound-identity', s06CompoundIdentityDir)
  const s06CompoundIdentity05 = runScript(STEP05, exactSessionArgs(s06CompoundIdentityDir))
  const s06CompoundIdentity06 = runScript(STEP06, exactSessionArgs(s06CompoundIdentityDir))
  check('S06 复合result身份错配保持有效日志且计数完整', s06CompoundIdentity05.status === 0 && s06CompoundIdentity05.output.includes('"tool/result":3') && s06CompoundIdentity05.output.includes('"agent/inbox/spliced":3') && !s06CompoundIdentity05.output.includes('INCOMPLETE'))
  check('S06 复合result仅身份正确的失败项报一次错误', s06CompoundIdentity06.status === 0 && s06CompoundIdentity06.output.includes('TOOL-ERROR s06-identity-error') && countOf(s06CompoundIdentity06.output, 'TOOL-ERROR') === 1 && !s06CompoundIdentity06.output.includes('s06-identity-ok') && !s06CompoundIdentity06.output.includes('s06-identity-mismatch'))

  const s06CompoundMixedBadDir = join(s06Workspace, 's06-compound-mixed-bad-row')
  const s06CompoundMixedBadText = [
    JSON.stringify(session('s06-compound-mixed-bad-row')),
    JSON.stringify({ type: 'request/header', data: { header: { config: { model: 's06-compound-mixed-scalar' }, tools: ['read'] } } }),
    '{"bad":',
    JSON.stringify({ fixture: 's06-compound-mixed-non-event' }),
    JSON.stringify({ type: ['request/header', 'agent/inbox/spliced'], data: { header: { config: { model: 's06-compound-mixed-model' }, tools: ['read'] } } }),
    JSON.stringify(s06CompoundResult('s06-compound-mixed-result', true, 's06-compound-mixed-error')),
  ].join(String.fromCharCode(10)) + String.fromCharCode(10)
  mkdirSync(s06CompoundMixedBadDir, { recursive: true })
  writeFileSync(join(s06CompoundMixedBadDir, SESSION_LOG_NAME), zstdCompressSync(Buffer.from(s06CompoundMixedBadText, 'utf8')))
  saveFixtureProof('s06-compound-mixed-bad-row', s06CompoundMixedBadDir)
  const s06CompoundMixedBadReplay = replayJsonl(join(s06CompoundMixedBadDir, SESSION_LOG_NAME))
  const s06CompoundMixedBad05 = runScript(STEP05, exactSessionArgs(s06CompoundMixedBadDir))
  const s06CompoundMixedBad06 = runScript(STEP06, exactSessionArgs(s06CompoundMixedBadDir))
  check('S06 复合混合坏行回放6行1坏JSON', s06CompoundMixedBadReplay.rowCount === 6 && s06CompoundMixedBadReplay.invalid === 1, replayDiagnostic(s06CompoundMixedBadReplay))
  check('S06 复合混合坏行 step05 exit1/INCOMPLETE并保留坏行后摘要', s06CompoundMixedBad05.status === 1 && s06CompoundMixedBad05.signal === null && s06CompoundMixedBad05.error === undefined && s06CompoundMixedBad05.output.includes('INCOMPLETE') && s06CompoundMixedBad05.output.includes('invalid JSON') && s06CompoundMixedBad05.output.includes('invalid event structure') && s06CompoundMixedBad05.output.includes('L5 model=s06-compound-mixed-model tools=1'), childDiagnostic(s06CompoundMixedBad05))
  check('S06 复合混合坏行 step06 exit1/INCOMPLETE并保留坏行后复合错误', s06CompoundMixedBad06.status === 1 && s06CompoundMixedBad06.signal === null && s06CompoundMixedBad06.error === undefined && s06CompoundMixedBad06.output.includes('INCOMPLETE') && s06CompoundMixedBad06.output.includes('invalid JSON') && s06CompoundMixedBad06.output.includes('invalid event structure') && s06CompoundMixedBad06.output.includes('L5 HEADER model=s06-compound-mixed-model effort=- tools=1') && s06CompoundMixedBad06.output.includes('L6 TOOL-ERROR s06-compound-mixed-error') && countOf(s06CompoundMixedBad06.output, 'TOOL-ERROR') === 1, childDiagnostic(s06CompoundMixedBad06))

  const s06CompoundContrastDir = join(s06Workspace, 's06-compound-contrast')
  writeSession(s06CompoundContrastDir, SESSION_LOG_NAME, [
    session('s06-compound-contrast'),
    { type: 'request/header', data: { header: { config: { model: 's06-scalar-model', reasoningEffort: 'medium' }, tools: ['scalar'] } } },
    { type: ['request/header', 'agent/inbox/spliced'], data: { header: { config: { model: 's06-nested-model', reasoningEffort: 'high' }, tools: ['read', 'pwsh'] } } },
    { type: ['request/header', 'agent/inbox/spliced'], data: { config: { model: 's06-direct-model', reasoningEffort: 'low' }, tools: ['direct'] } },
    { type: ['request/header', 'request/header', 'agent/inbox/spliced'], data: { header: { config: { model: 's06-duplicate-model' }, tools: [] } } },
    { type: ['request/header', 'agent/inbox/spliced'], data: { header: { config: {}, tools: { length: 73 } } } },
    { type: ['request/header', 'agent/inbox/spliced'], data: { header: { config: { model: 's06-model-no-tools' }, tools: { length: 73 } } } },
    { type: ['request/header-extra', 'agent/inbox/spliced'], data: { config: { model: 's06-fake-header' }, tools: ['fake'] } },
    { type: 'plan/mode', data: { mode: 's06-scalar-mode' } },
    { type: ['plan/mode', 'agent/inbox/spliced'], data: { mode: 's06-compound-mode' } },
    { type: ['plan/mode', 'plan/mode', 'agent/inbox/spliced'], data: { mode: 's06-duplicate-mode' } },
    { type: ['plan/mode', 'agent/inbox/spliced'] },
    { type: ['plan/mode-extra', 'agent/inbox/spliced'], data: { mode: 's06-fake-mode' } },
    { type: 'tool/call', data: { name: 'ask_user_question', arguments: JSON.stringify({ question: 's06 scalar call' }) } },
    { type: ['tool/call', 'agent/inbox/spliced'], data: { name: 'send_message', arguments: JSON.stringify({ text: 's06 compound call' }) } },
    { type: ['tool/call', 'tool/call', 'agent/inbox/spliced'], data: { name: 'subagent_plan', arguments: JSON.stringify({ prompt: 's06 duplicate call' }) } },
    { type: ['tool/call', 'agent/inbox/spliced'], data: { name: 'save_plan', arguments: JSON.stringify({ plan: 's06 unsupported call' }) } },
    { type: ['tool/call-extra', 'agent/inbox/spliced'], data: { name: 'ask_user_question', arguments: JSON.stringify({ question: 's06 fake call' }) } },
    { ...s06CompoundResult('s06-branch-error', true, 's06-branch-error'), type: ['request/header', 'tool/result', 'agent/inbox/spliced'] },
    { type: 'request/header', data: { header: { config: {}, tools: { length: 73 } } } },
  ])
  saveFixtureProof('s06-compound-contrast', s06CompoundContrastDir)
  const s06CompoundContrast05 = runScript(STEP05, exactSessionArgs(s06CompoundContrastDir))
  const s06CompoundContrast06 = runScript(STEP06, exactSessionArgs(s06CompoundContrastDir))
  const s06CompoundContrast05Full = runScript(STEP05, exactSessionArgs(s06CompoundContrastDir, '--output-mode', 'full'))
  check('S06 复合对照好日志两只CLI均退出0且无INCOMPLETE', s06CompoundContrast05.status === 0 && s06CompoundContrast06.status === 0 && s06CompoundContrast05Full.status === 0 && s06CompoundContrast05.signal === null && s06CompoundContrast06.signal === null && s06CompoundContrast05Full.signal === null && s06CompoundContrast05.error === undefined && s06CompoundContrast06.error === undefined && s06CompoundContrast05Full.error === undefined && !s06CompoundContrast05.output.includes('INCOMPLETE') && !s06CompoundContrast06.output.includes('INCOMPLETE') && !s06CompoundContrast05Full.output.includes('INCOMPLETE'))
  check('S06 step05标量/复合header与plan精确匹配且每行一次', countOf(s06CompoundContrast05.output, 'model=s06-') === 5 && s06CompoundContrast05.output.includes('L2 model=s06-scalar-model tools=1') && s06CompoundContrast05.output.includes('L3 model=s06-nested-model tools=2') && s06CompoundContrast05.output.includes('L4 model=s06-direct-model tools=1') && s06CompoundContrast05.output.includes('L5 model=s06-duplicate-model tools=0') && s06CompoundContrast05.output.includes('L7 model=s06-model-no-tools tools=unknown') && s06CompoundContrast05.output.includes('--- plan/mode 事件 count=3 ---') && s06CompoundContrast05.output.includes('L9 summary={"type":"object","keyCount":1,"keys":["mode"],"truncatedKeys":0}') && s06CompoundContrast05.output.includes('L10 summary={"type":"object","keyCount":1,"keys":["mode"],"truncatedKeys":0}') && s06CompoundContrast05.output.includes('L11 summary={"type":"object","keyCount":1,"keys":["mode"],"truncatedKeys":0}') && !s06CompoundContrast05.output.includes('s06-fake-') && !s06CompoundContrast05.output.includes('s06-header-no-evidence') && s06CompoundContrast05.output.includes('"request/header":9') && s06CompoundContrast05.output.includes('"plan/mode":5') && s06CompoundContrast05.output.includes('"tool/call":5') && s06CompoundContrast05.output.includes('L20 model=undefined tools=0'))
  check('S06 step06标量/复合header、受支持call与独立结果分支均一次', countOf(s06CompoundContrast06.output, ' HEADER ') === 5 && s06CompoundContrast06.output.includes('L2 HEADER model=s06-scalar-model effort=medium tools=1') && s06CompoundContrast06.output.includes('L3 HEADER model=s06-nested-model effort=high tools=2') && !s06CompoundContrast06.output.includes('L4 HEADER') && s06CompoundContrast06.output.includes('L5 HEADER model=s06-duplicate-model effort=- tools=0') && s06CompoundContrast06.output.includes('L7 HEADER model=s06-model-no-tools effort=- tools=unknown') && s06CompoundContrast06.output.includes('L20 HEADER model=undefined effort=- tools=73') && countOf(s06CompoundContrast06.output, 'CALL ') === 3 && s06CompoundContrast06.output.includes('CALL ask_user_question') && s06CompoundContrast06.output.includes('CALL send_message') && s06CompoundContrast06.output.includes('CALL subagent_plan') && s06CompoundContrast06.output.includes('TOOL-ERROR s06-branch-error') && countOf(s06CompoundContrast06.output, 'TOOL-ERROR') === 1 && !s06CompoundContrast06.output.includes('s06-fake-') && !s06CompoundContrast06.output.includes('s06 unsupported call'))

  check('S06 step05 full模式保留复合plan/mode原数据', s06CompoundContrast05Full.status === 0 && s06CompoundContrast05Full.output.includes('L9 {\"mode\":\"s06-scalar-mode\"}') && s06CompoundContrast05Full.output.includes('L10 {\"mode\":\"s06-compound-mode\"}') && s06CompoundContrast05Full.output.includes('L11 {\"mode\":\"s06-duplicate-mode\"}'))
  const s06CallEvidenceRoot = join(fixtureProofDir, 's06-persistent-inputs')
  mkdirSync(s06CallEvidenceRoot)
  const s06CallContrastDir = join(s06CallEvidenceRoot, 's06-compound-call-contrast')
  writeSession(s06CallContrastDir, SESSION_LOG_NAME, [
    session('s06-compound-call-contrast'),
    { type: ['tool/call', 'agent/inbox/spliced'], data: { name: 'pwsh', arguments: JSON.stringify({ command: 'Get-ChildItem' }) } },
    { type: ['tool/call', 'agent/inbox/spliced'], data: { name: 'pwsh' } },
    { ...s06CompoundResult('s06-call-error', true, 's06-call-error'), type: ['tool/call', 'tool/result', 'agent/inbox/spliced'], data: { name: 'pwsh', arguments: { command: 'bad-shape' }, ...s06CompoundResult('s06-call-error', true, 's06-call-error').data } },
    { type: ['tool/call', 'agent/inbox/spliced'], data: { name: 'send_message', arguments: 'after-call' } },
    { type: ['tool/call', 'agent/inbox/spliced'], data: { name: 'ask_user_question', arguments: { question: 'not-readable' } } },
  ])
  saveFixtureProof('s06-compound-call-contrast', s06CallContrastDir)
  const s06CallContrast06 = runScript(STEP06, ['--host-root', s06CallEvidenceRoot, '--session-dir', s06CallContrastDir])
  check('S06 复合pwsh严格参数、坏call同条result与下行继续', s06CallContrast06.status === 0 && s06CallContrast06.signal === null && s06CallContrast06.error === undefined && s06CallContrast06.output.includes('L2 PWSH-CALL Get-ChildItem') && !s06CallContrast06.output.includes('L3 PWSH-CALL') && s06CallContrast06.output.includes('L4 TOOL-ERROR s06-call-error') && s06CallContrast06.output.includes('L5 CALL send_message after-call') && !s06CallContrast06.output.includes('L6 CALL ask_user_question') && countOf(s06CallContrast06.output, 'TOOL-ERROR') === 1)

  const s06BufferSha256 = (buffer) => createHash('sha256').update(buffer).digest('hex')
  const s06InputSpec = (label, directory) => {
    const inputPath = join(directory, SESSION_LOG_NAME)
    const proofPath = join(fixtureProofDir, label + '.session.v4.jsonl.zstd')
    const inputBuffer = readFileSync(inputPath)
    const proofBuffer = readFileSync(proofPath)
    return { inputPath, inputBytes: inputBuffer.length, inputSha256: s06BufferSha256(inputBuffer), proofPath, proofBytes: proofBuffer.length, proofSha256: s06BufferSha256(proofBuffer), inputMatchesProof: inputBuffer.equals(proofBuffer) }
  }
  const s06SourceSha256After = Object.fromEntries(g2SourceFiles.map((file) => [file, sha256Text(readFileSync(file, 'utf8'))]))
  const s06NewSubprocesses = [
    { label: 's06-compound-identity-step05', script: STEP05, outcome: s06CompoundIdentity05, input: s06InputSpec('s06-compound-identity', s06CompoundIdentityDir) },
    { label: 's06-compound-identity-step06', script: STEP06, outcome: s06CompoundIdentity06, input: s06InputSpec('s06-compound-identity', s06CompoundIdentityDir) },
    { label: 's06-compound-mixed-bad-row-step05', script: STEP05, outcome: s06CompoundMixedBad05, input: s06InputSpec('s06-compound-mixed-bad-row', s06CompoundMixedBadDir) },
    { label: 's06-compound-mixed-bad-row-step06', script: STEP06, outcome: s06CompoundMixedBad06, input: s06InputSpec('s06-compound-mixed-bad-row', s06CompoundMixedBadDir) },
    { label: 's06-compound-contrast-step05', script: STEP05, outcome: s06CompoundContrast05, input: s06InputSpec('s06-compound-contrast', s06CompoundContrastDir) },
    { label: 's06-compound-contrast-step06', script: STEP06, outcome: s06CompoundContrast06, input: s06InputSpec('s06-compound-contrast', s06CompoundContrastDir) },
    { label: 's06-compound-contrast-step05-full', script: STEP05, outcome: s06CompoundContrast05Full, input: s06InputSpec('s06-compound-contrast', s06CompoundContrastDir) },
    { label: 's06-compound-call-contrast-step06', script: STEP06, outcome: s06CallContrast06, input: s06InputSpec('s06-compound-call-contrast', s06CallContrastDir) },
  ]
  writeFileSync(join(fixtureProofDir, 's06-subprocess-evidence.json'), JSON.stringify({
    node: process.execPath,
    nodeVersion: process.version,
    sourceSha256Before: g2SourceSha256Before,
    sourceSha256After: s06SourceSha256After,
    preload: pathToFileURL(HOST_PRELOAD).href,
    preloadPath: HOST_PRELOAD,
    DSH_INSTALL_ROOT: process.env.DSH_INSTALL_ROOT ?? null,
    runnerSource: fileURLToPath(import.meta.url),
    runnerSourceSha256: sha256Text(readFileSync(fileURLToPath(import.meta.url), 'utf8')),
    subprocesses: s06NewSubprocesses.map(({ label, script, outcome, input }) => ({
      label,
      command: outcome.argv,
      scriptArgv: outcome.scriptArgv,
      node: process.execPath,
      nodeVersion: process.version,
      source: script,
      sourceSha256: sha256Text(readFileSync(script, 'utf8')),
      input,
      status: outcome.status,
      signal: outcome.signal,
      error: outcome.error ? { name: outcome.error.name ?? null, code: outcome.error.code ?? null, message: outcome.error.message ?? String(outcome.error) } : null,
      raw: { stdout: outcome.stdout, stderr: outcome.stderr, evidence: outcome.raw },
    })),
  }, null, 2) + String.fromCharCode(10))

  saveFixtureMapping([
    { label: 's07-parent-only', script: STEP07, outcome: s07ParentOnly },
    { label: 's07-no-sample-parent', script: STEP07, outcome: s07NoSample },
    { label: 's07-legal-parent', script: STEP07, outcome: s07Legal },
    { label: 's07-bad-log', script: STEP07, outcome: s07BadLog },
    { label: 's06-pure-non-event-step05', script: STEP05, outcome: s06PureNonEvent05 },
    { label: 's06-pure-non-event-step06', script: STEP06, outcome: s06PureNonEvent06 },
    { label: 's06-mixed-bad-row-step05', script: STEP05, outcome: s06Mixed05 },
    { label: 's06-mixed-bad-row-step06', script: STEP06, outcome: s06Mixed06 },
    { label: 's06-compound-results-step05', script: STEP05, outcome: s06Compound05 },
    { label: 's06-compound-results-step06', script: STEP06, outcome: s06Compound06 },
    { label: 's06-compound-identity-step05', script: STEP05, outcome: s06CompoundIdentity05 },
    { label: 's06-compound-identity-step06', script: STEP06, outcome: s06CompoundIdentity06 },
    { label: 's06-compound-mixed-bad-row-step05', script: STEP05, outcome: s06CompoundMixedBad05 },
    { label: 's06-compound-mixed-bad-row-step06', script: STEP06, outcome: s06CompoundMixedBad06 },
    { label: 's06-compound-contrast-step05', script: STEP05, outcome: s06CompoundContrast05 },
    { label: 's06-compound-contrast-step06', script: STEP06, outcome: s06CompoundContrast06 },
    { label: 's06-compound-contrast-step05-full', script: STEP05, outcome: s06CompoundContrast05Full },
    { label: 's06-compound-call-contrast-step06', script: STEP06, outcome: s06CallContrast06 },
  ])
  const s06WriteOkDir = join(s06Workspace, 's06-write-ok')
  writeSession(s06WriteOkDir, SESSION_LOG_NAME, [
    session('s06-write-ok'),
    { type: 'agent-preset/selected', data: { agentPreset: 'extra-plan-reviewer' } },
    call('write', 's06-write-ok-1', { file: 'a.txt', text: 'x' }),
    result('s06-write-ok-1', false, 'file written'),
  ])
  const s06WriteOk = runScript(STEP06, exactSessionArgs(s06WriteOkDir))
  const s06WriteOkBody = s06WriteOk.output.split('\n').filter((line) => !/^===== 会话 .+ =====$/.test(line.trim()) && !line.trim().startsWith('[host-deps]')).join('\n')
  checkFidelity('S06-3 反例 reviewer write 成功在本查看器不可观测（保真断言，剔查看器会话标题行与 host-deps 横幅后输出 trim 为空）', s06WriteOk.status === 0 && s06WriteOkBody.trim() === '', String(s06WriteOk.output).slice(0, 200))
  // S06-5：PTC 会话直呼非 run_code 工具；宿主 pre-execute 早退文案由夹具逐字提供。
  // 该文案取自 pe-test/docs/ai-实机闸门测试流程.md 的 C10 陷阱条目完整模板
  // （unknown tool "<name>": only run_code is callable directly — call <name> from inside a run_code program instead）
  // 并按 name=web_search 实例化；文档同时明令该文案不算闸门证据，故本段只作查看器回显保真断言（checkFidelity），不计入规则通过。
  const s06PtcDir = join(s06Workspace, 's06-ptc-unknown')
  const s06PtcUnknownText = 'unknown tool "web_search": only run_code is callable directly — call web_search from inside a run_code program instead'
  writeSession(s06PtcDir, SESSION_LOG_NAME, [
    session('s06-ptc-unknown'),
    { type: 'agent-preset/selected', data: { agentPreset: 'extra-plan-planner' } },
    call('web_search', 's06-ptc-1', { query: 's06 fixture ptc direct call' }),
    result('s06-ptc-1', true, s06PtcUnknownText),
  ])
  const s06Ptc = runScript(STEP06, exactSessionArgs(s06PtcDir))
  const s06PtcToolErrorLines = s06Ptc.output.split('\n').map((line) => line.trim()).filter((line) => line.includes('TOOL-ERROR'))
  const s06PtcReason = s06PtcToolErrorLines.length === 1 ? s06PtcToolErrorLines[0].slice(s06PtcToolErrorLines[0].indexOf('TOOL-ERROR') + 'TOOL-ERROR'.length).trim() : ''
  checkFidelity('S06-5 PTC 直呼非 run_code 工具的回显保真（保真断言：仅验证查看器逐字回显 C10 早退文案，按文档 C10 该文案不计入闸门证据）', s06Ptc.status === 0 && s06PtcToolErrorLines.length === 1 && s06PtcReason === s06PtcUnknownText, JSON.stringify({ lines: s06PtcToolErrorLines.length, reason: s06PtcReason }))


  // S06-4：三类 gate 取值（route→purpose→clarify）的 ask 标签各一条 ask 调用与结果；查看器按日志顺序逐行打印
  // CALL ask_user_question，故用三个标签在输出行上的下标做严格递增比较（不做宽松 includes）。
  const s06AskOrderDir = join(s06Workspace, 's06-ask-order')
  const s06AskAnchors = ['route', 'purpose', 'clarify']
  writeSession(s06AskOrderDir, SESSION_LOG_NAME, [
    session('s06-ask-order'),
    { type: 'agent-preset/selected', data: { agentPreset: 'extra-plan-planner' } },
    ...s06AskAnchors.flatMap((anchor, index) => [
      call('ask_user_question', 's06-ask-' + index, { question: 's06-ask-anchor-' + anchor }),
      result('s06-ask-' + index, false, 's06-ask-answer-' + anchor),
    ]),
  ])
  const s06AskOrder = runScript(STEP06, exactSessionArgs(s06AskOrderDir))
  const s06AskOrderLines = s06AskOrder.output.split('\n')
  const s06AskOrderIndexes = s06AskAnchors.map((askAnchor) => s06AskOrderLines.findIndex((line) => line.includes('CALL ask_user_question') && line.includes('s06-ask-anchor-' + askAnchor)))
  check('S06-4 三类 gate 取值的 ask 回显顺序在查看器输出中保持', s06AskOrder.status === 0 && s06AskOrderIndexes.every((index) => index >= 0) && s06AskOrderIndexes.every((index, position) => position === 0 || index > s06AskOrderIndexes[position - 1]), JSON.stringify(s06AskOrderIndexes))

  const pairWorkspace = join(sessionsRoot, 'pair-workspace')
  const pairDir = join(pairWorkspace, 'pair-main-v4')
  const pairChildDir = join(pairWorkspace, 'pair-child-v4')
  const pairBudgetOnlyDir = join(pairWorkspace, 'pair-budget-only-v4')
  writeSession(pairDir, SESSION_LOG_NAME, [
    session('pair-main-v4'),
    call('save_plan', 'pair-ordinary-1', { plan: 'pair-child-v4' }),
    result('pair-ordinary-1', undefined, 'ordinary pair-child-v4'),
    call('subagent_plan', 'pair-native-1', { prompt: 'pair-child-v4' }),
    result('pair-native-1', false, 'pair-child-v4'),
    { type: 'tool/ptc-dispatch-start', data: { subCallId: 'pair-ptc-1', name: 'subagent_plan', arguments: { prompt: 'pair-child-v4' } } },
    { type: 'tool/ptc-dispatch', data: { subCallId: 'pair-ptc-1', name: 'subagent_plan', arguments: {}, isError: false, content: [{ type: 'text', text: 'pair-child-v4' }] } },
    { type: 'tool/ptc-dispatch-start', data: { subCallId: 'pair-collision-1', name: 'subagent_plan', arguments: { prompt: 'pair-child-v4-extra' } } },
    { type: 'tool/ptc-dispatch', data: { subCallId: 'pair-collision-1', name: 'subagent_plan', arguments: {}, isError: false, content: [{ type: 'text', text: 'pair-child-v4-extra' }] } },
    result('pair-error-1', true, 'pair-error'),
    inboxResult('pair-inbox-1', 'pair-inbox-error'),
    badIdentityResult('pair-bad-1', 'pair-bad-identity'),
    result('pair-orphan-1', false, 'pair-child-v4'),
  ])
  writeSession(pairChildDir, SESSION_LOG_NAME, [
    session('pair-child-v4', { parentSession: 'pair-main-v4', origin: 'subagent', delegationDepth: 1 }),
    { type: 'plan/mode', data: { mode: 'continuable', plan: 'pair-child-plan' } },
    descriptor(),
    { type: 'assistant/message', data: { message: { id: 'pair-assistant', role: 'assistant', source: { kind: 'model', provider: 'pair-provider', model: 'pair-model' }, content: [{ type: 'text', text: 'pair child output' }] } } },
    { type: 'user/message', data: { message: { id: 'pair-user', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'pair child content' }] } } },
    { type: 'user/message', data: { message: { id: 'pair-budget', role: 'user', source: { kind: 'plugin:dsh-extra-plan' }, content: [{ type: 'text', text: '本轮探查预算还剩 2 次，未查项记入待确认假设清单' }] } } },
  ])
  writeSession(pairBudgetOnlyDir, SESSION_LOG_NAME, [
    session('pair-budget-only-v4', { parentSession: 'pair-main-v4', origin: 'subagent', delegationDepth: 1 }),
    descriptor(),
    { type: 'user/message', data: { message: { id: 'pair-budget-only', role: 'user', source: { kind: 'plugin:dsh-extra-plan' }, content: [{ type: 'text', text: '本轮探查预算还剩 1 次，未查项记入待确认假设清单' }] } } },
  ])
  const pairReplay = replayJsonl(join(pairDir, SESSION_LOG_NAME))
  check('pair-only fixture 解压 JSONL 可解析', pairReplay.frameCount > 0 && pairReplay.invalid === 0)
  const pairStep06 = runScript(STEP06, exactSessionArgs(pairDir))
  check('pair-only canonical结果仅true产生错误诊断', pairStep06.status === 0 && countOf(pairStep06.output, 'TOOL-ERROR') === 1 && pairStep06.output.includes('pair-error') && !pairStep06.output.includes('pair-inbox-error') && !pairStep06.output.includes('pair-bad-identity'))
  const pairStep07Args = idSessionArgs('pair-main-v4', pairWorkspace, '--discover-children')
  const pairStep07 = runScript(STEP07, pairStep07Args, { PLANNER_PROMPT_SUFFIX: 'pair-suffix' })
  const pairStep07Full = runScript(STEP07, [...pairStep07Args, '--full'], { PLANNER_PROMPT_SUFFIX: 'pair-suffix' })
  check('pair-only step-07仅唯一native/PTC真配对complete且普通/碰撞/孤立无link', pairStep07.status === 0 && pairStep07Full.status === 0 && countOf(pairStep07.output, '父工具关联：subagent_plan') === 2 && !pairStep07.output.includes('父工具关联：save_plan') && pairStep07.output.includes('complete=yes'))
  check('pair-only预算独立索引全文且不提升suffix等级', pairStep07.output.includes('A43 budgetNotice index count=1') && pairStep07Full.output.includes('BUDGET-NOTICE kind=plugin:dsh-extra-plan') && pairStep07Full.output.includes('budgetNotice fragment（完整；not suffix）') && pairStep07.output.includes('suffix判定=absent') && pairStep07.output.includes('suffix判定=no-log') && pairStep07Full.output.includes('suffix判定=absent') && pairStep07Full.output.includes('suffix判定=no-log'))
  const wWorkspace = join(sessionsRoot, 'w-workspace')
  const wMainDir = join(wWorkspace, 'w-main-v4')
  const wChildNames = [
    'session-w-shared',
    'w-shared',
    'w-native-multi-a',
    'w-native-multi-b',
    'w-ptc-multi-a',
    'w-ptc-multi-b',
    'w-call-only-multi-a',
    'w-call-only-multi-b',
    'w-native-ok',
    'w-ptc-ok',
    'w-call-only-ok',
  ]
  const writeWChild = (directoryName, id, text = '') => {
    const events = [
      session(id, { parentSession: 'w-main-v4', origin: 'subagent', delegationDepth: 1 }),
      { type: 'plan/mode', data: { mode: 'continuable', plan: id + '-plan' } },
      descriptor(),
    ]
    if (text !== '') events.push({ type: 'user/message', data: { message: { id: id + '-user', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] } } })
    writeSession(join(wWorkspace, directoryName), SESSION_LOG_NAME, events)
  }
  writeWChild('session-w-shared', 'session-w-shared')
  writeWChild('w-shared', 'w-shared', 'w shared child w-suffix')
  writeWChild('w-native-multi-a', 'w-native-multi-a')
  writeWChild('w-native-multi-b', 'w-native-multi-b')
  writeWChild('w-ptc-multi-a', 'w-ptc-multi-a')
  writeWChild('w-ptc-multi-b', 'w-ptc-multi-b')
  writeWChild('w-call-only-multi-a', 'w-call-only-multi-a')
  writeWChild('w-call-only-multi-b', 'w-call-only-multi-b')
  writeWChild('w-native-ok', 'w-native-ok')
  writeWChild('w-ptc-ok', 'w-ptc-ok')
  writeWChild('w-call-only-ok', 'w-call-only-ok')
  writeSession(wMainDir, SESSION_LOG_NAME, [
    session('w-main-v4'),
    call('subagent_plan', 'w-shared-1', { prompt: 'session-w-shared' }),
    result('w-shared-1', false, 'session-w-shared'),
    call('subagent_plan', 'w-native-multi-1', { prompt: 'w-native-multi-a w-native-multi-b' }),
    result('w-native-multi-1', false, 'w-native-multi-a w-native-multi-b'),
    { type: 'tool/ptc-dispatch-start', data: { subCallId: 'w-ptc-multi-1', name: 'subagent_plan', arguments: { prompt: 'w-ptc-multi-a w-ptc-multi-b' } } },
    { type: 'tool/ptc-dispatch', data: { subCallId: 'w-ptc-multi-1', name: 'subagent_plan', arguments: {}, isError: false, content: [{ type: 'text', text: 'w-ptc-multi-a w-ptc-multi-b' }] } },
    call('subagent_plan', 'w-call-only-multi-1', { prompt: 'w-call-only-multi-a w-call-only-multi-b' }),
    call('subagent_plan', 'w-native-ok-1', { prompt: 'w-native-ok' }),
    result('w-native-ok-1', false, 'w-native-ok'),
    { type: 'tool/ptc-dispatch-start', data: { subCallId: 'w-ptc-ok-1', name: 'subagent_plan', arguments: { prompt: 'w-ptc-ok' } } },
    { type: 'tool/ptc-dispatch', data: { subCallId: 'w-ptc-ok-1', name: 'subagent_plan', arguments: {}, isError: false, content: [{ type: 'text', text: 'w-ptc-ok' }] } },
    call('subagent_plan', 'w-call-only-ok-1', { prompt: 'w-call-only-ok' }),
  ])
  const writeWAmbiguityCase = ({ label, carrier, kind, children, mention }) => {
    const workspace = join(sessionsRoot, 'w-ambiguity-' + label)
    const parentId = 'w-ambiguity-' + label + '-main'
    const parentDir = join(workspace, parentId)
    const callId = 'w-ambiguity-' + label + '-call'
    for (const child of children) {
      writeSession(join(workspace, child.directory), SESSION_LOG_NAME, [
        session(child.id, { parentSession: parentId, origin: 'subagent', delegationDepth: 1 }),
        { type: 'plan/mode', data: { mode: 'continuable', plan: child.id + '-plan' } },
        descriptor(),
      ])
    }
    const parentEvents = [session(parentId)]
    if (carrier === 'native') {
      parentEvents.push(call('subagent_plan', callId, { prompt: mention }), result(callId, false, mention))
    } else if (carrier === 'ptc') {
      parentEvents.push(
        { type: 'tool/ptc-dispatch-start', data: { subCallId: callId, name: 'subagent_plan', arguments: { prompt: mention } } },
        { type: 'tool/ptc-dispatch', data: { subCallId: callId, name: 'subagent_plan', arguments: {}, isError: false, content: [{ type: 'text', text: mention }] } },
      )
    } else if (carrier === 'call-only') {
      parentEvents.push(call('subagent_plan', callId, { prompt: mention }))
    } else {
      throw new Error('unknown ambiguity carrier: ' + carrier)
    }
    writeSession(parentDir, SESSION_LOG_NAME, parentEvents)
    const replay = replayJsonl(join(parentDir, SESSION_LOG_NAME))
    check('W独立歧义fixture ' + label + ' 解压JSONL可解析', replay.frameCount > 0 && replay.rowCount > 0 && replay.invalid === 0)
    const outcome = runScript(STEP07, idSessionArgs(parentId, workspace, '--discover-children'), { PLANNER_PROMPT_SUFFIX: 'w-suffix' })
    const fullOutcome = runScript(STEP07, [...idSessionArgs(parentId, workspace, '--discover-children'), '--full'], { PLANNER_PROMPT_SUFFIX: 'w-suffix' })
    const expectedReason = kind === 'unique' ? 'multiple-child-targets' : 'alias-multiple-candidates'
    const expectedAliases = kind === 'shared' ? ['same-alias'] : kind === 'unique' ? ['unique-target-a', 'unique-target-b'] : ['mixed-unique', 'same-alias']
    const expectedCandidates = children.map((child) => child.directory).sort()
    const diagnosticNeedles = [
      'reason=' + expectedReason,
      'callId=' + callId,
      'parentLine=L2',
      'aliases=' + JSON.stringify(expectedAliases),
      'candidates=' + JSON.stringify(expectedCandidates),
    ]
    for (const [mode, current] of [['compact', outcome], ['full', fullOutcome]]) {
      check('W独立歧义' + label + ' ' + mode + '退出0且诊断字段齐全', current.status === 0 && diagnosticNeedles.every((needle) => current.output.includes(needle)) && current.output.includes('role-evidence-insufficient') && !current.output.includes('role=pro规划') && !current.output.includes('suffix判定=verified-injection'))
      check('W独立歧义' + label + ' ' + mode + '不产生任何child link', children.every((child) => !current.output.includes('child ID=' + child.directory + ' complete=')) && (mode === 'compact' || current.output.includes('A44 parent association ambiguity full=')))
    }
  }
  const wAmbiguityCases = [
    { label: 'native-shared-alias', carrier: 'native', kind: 'shared', mention: 'same-alias', children: [{ directory: 'same-alias', id: 'same-alias-header-a' }, { directory: 'session-same-alias', id: 'same-alias-header-b' }] },
    { label: 'ptc-two-unique', carrier: 'ptc', kind: 'unique', mention: 'unique-target-a unique-target-b', children: [{ directory: 'unique-target-a', id: 'unique-target-a-header' }, { directory: 'unique-target-b', id: 'unique-target-b-header' }] },
    { label: 'call-only-mixed-alias', carrier: 'call-only', kind: 'mixed', mention: 'mixed-unique same-alias', children: [{ directory: 'mixed-unique', id: 'mixed-unique-header' }, { directory: 'same-alias', id: 'same-alias-header-a' }, { directory: 'session-same-alias', id: 'same-alias-header-b' }] },
  ]
  for (const ambiguityCase of wAmbiguityCases) writeWAmbiguityCase(ambiguityCase)
  const wSessionFiles = [wMainDir, ...wChildNames.map((name) => join(wWorkspace, name))].map((directory) => join(directory, SESSION_LOG_NAME))
  const wReplays = wSessionFiles.map((file) => replayJsonl(file))
  for (const replay of wReplays) {
    check('W独立fixture解压 JSONL全部可解析：' + replay.file.split(String.fromCharCode(92)).join('/').split('/').slice(-2).join('/'), replay.frameCount > 0 && replay.rowCount > 0 && replay.invalid === 0, replayDiagnostic(replay))
  }
  const wStep07Args = idSessionArgs('w-main-v4', wWorkspace, '--discover-children')
  const wStep07 = runScript(STEP07, wStep07Args, { PLANNER_PROMPT_SUFFIX: 'w-suffix' })
  const wStep07Full = runScript(STEP07, [...wStep07Args, '--full'], { PLANNER_PROMPT_SUFFIX: 'w-suffix' })
  const wAmbiguityNeedles = [
    'callId=w-shared-1',
    'reason=alias-multiple-candidates',
    'callId=w-native-multi-1',
    'callId=w-ptc-multi-1',
    'callId=w-call-only-multi-1',
    'reason=multiple-child-targets',
  ]
  check('W step-07 compact/full歧义诊断均退出0且含原因、callId、父行号、候选child', wStep07.status === 0 && wStep07Full.status === 0 && wAmbiguityNeedles.every((needle) => wStep07.output.includes(needle) && wStep07Full.output.includes(needle)) && wStep07.output.includes('parentLine=L2') && wStep07.output.includes('candidates=["session-w-shared","w-shared"]') && wStep07Full.output.includes('A44 parent association ambiguity full='))
  const wAmbiguousChildren = ['session-w-shared', 'w-shared', 'w-native-multi-a', 'w-native-multi-b', 'w-ptc-multi-a', 'w-ptc-multi-b', 'w-call-only-multi-a', 'w-call-only-multi-b']
  check('W多候选/多unique目标/多child call-only均不建link', wAmbiguousChildren.every((child) => !wStep07.output.includes('child ID=' + child + ' complete=')) && wStep07.output.includes('role-evidence-insufficient') && !wStep07.output.includes('suffix判定=verified-injection'))
  check('W唯一native/PTC/call-only正例保留', wStep07.output.includes('child ID=w-native-ok complete=yes') && wStep07.output.includes('child ID=w-ptc-ok complete=yes') && wStep07.output.includes('child ID=w-call-only-ok complete=no'))
  const wStep07Raw = writeRawEvidence({ directory: v4EvidenceRoot, baseName: 'w-step07', stdout: wStep07.stdout, stderr: wStep07.stderr })
  checkRawEvidence('W step-07 raw', wStep07Raw, wStep07.stdout, wStep07.stderr)
  check('W step-07 raw保留status/error/argv关联', wStep07.status === 0 && wStep07.signal === null && wStep07.error === undefined && Array.isArray(wStep07.argv) && wStep07.argv.includes(STEP07))
  const batch05CatalogScope = join(sessionsRoot, 'b05-catalog-scope')
  const batch05CatalogMain = 'b05-catalog-parent'
  const catalogCaseDir = join(batch05CatalogScope, batch05CatalogMain)
  const catalogChildIds = ['b05-cat-dir-a', 'b05-cat-dir-b', 'b05-cat-dir-c']
  writeSession(catalogCaseDir, SESSION_LOG_NAME, [
    session(batch05CatalogMain),
    call('subagent_plan', 'b05-lookup-multi', { description: 'catalog duplicate fixture', prompt: 'no identity in parent prompt' }),
    result('b05-lookup-multi', false, 'successful bridge with no id'),
    { type: 'subagent/catalog', data: { childId: 'b05-shared-header', label: 'catalog duplicate fixture' } },
    call('subagent_plan', 'b05-lookup-unique', { description: 'catalog unique fixture', prompt: 'no identity in parent prompt' }),
    result('b05-lookup-unique', false, 'successful bridge with no id'),
    { type: 'subagent/catalog', data: { childId: 'b05-unique-header', label: 'catalog unique fixture' } },
  ])
  saveFixtureProof(batch05CatalogMain, catalogCaseDir)
  for (const [index, dir] of catalogChildIds.entries()) {
    const directory = join(batch05CatalogScope, dir)
    writeSession(directory, SESSION_LOG_NAME, [
      session(index < 2 ? 'b05-shared-header' : 'b05-unique-header', { parentSession: batch05CatalogMain, origin: 'subagent', delegationDepth: 1 }),
      descriptor(), batch05User('child text batch05-fixture-suffix'),
    ])
    saveFixtureProof(dir, directory)
  }
  const batch05Catalog = runScript(STEP07, idSessionArgs(batch05CatalogMain, batch05CatalogScope, '--discover-children'), batch05Env)
  check('第五批 S07 catalog 同 ID 双目录不关联而唯一映射可定档', batch05Catalog.status === 0
    && batch05Catalog.stdout.includes('reason=catalog-multiple-candidates callId=b05-lookup-multi parentLine=L2 resultLine=L3')
    && batch05Catalog.stdout.includes('candidates=["b05-cat-dir-a","b05-cat-dir-b"]')
    && catalogChildIds.slice(0, 2).every((dir) => !batch05Catalog.stdout.includes('child ID=' + dir + ' complete='))
    && batch05Catalog.stdout.includes('child ID=b05-cat-dir-c complete=yes') && countOf(batch05Catalog.stdout, 'suffix判定=verified-injection') === 1, batch05Catalog.output)

  // S07 断言块（合成夹具）：S07-1/2/6 + request/context、model/selection、attempted-only/content-only/no-log、one-shot 覆盖缺口。
  const s07Workspace = join(sessionsRoot, 's07-workspace')
  const s07MainDir = join(s07Workspace, 's07-main')
  writeSession(s07MainDir, SESSION_LOG_NAME, [
    session('s07-main'),
    call('subagent_plan', 's07-plan-ok-1', { prompt: 's07-child-ok' }),
    result('s07-plan-ok-1', false, 's07-child-ok'),
    call('subagent_plan', 's07-plan-content-1', { prompt: '父 prompt 含 s07-suffix' }),
    result('s07-plan-content-1', false, 's07-child-content'),
    call('subagent_review', 's07-review-1', { prompt: 's07-child-oneshot' }),
    result('s07-review-1', false, 's07-child-oneshot'),
    call('subagent_plan', 's07-dangling-1', { prompt: 's07-child-dangling' }),
  ])
  const writeS07Child = (name, events) => writeSession(join(s07Workspace, name), SESSION_LOG_NAME, events)
  writeS07Child('s07-child-ok', [
    session('s07-child-ok', { parentSession: 's07-main', origin: 'subagent', delegationDepth: 1 }),
    { type: 'plan/mode', data: { mode: 'continuable', plan: 's07-child-ok-plan' } },
    descriptor(),
    { type: 'request/header', data: { header: { config: { provider: 's07-provider', model: 's07-model' } } } },
    { type: 'request/context', data: { context: { provider: 's07-provider', model: 's07-model', contextWindow: 64000 } } },
    { type: 'model/selection', data: { provider: 's07-provider', model: 's07-model', reason: 'fixture' } },
    { type: 'assistant/message', data: { message: { id: 's07-a1', role: 'assistant', source: { kind: 'model', provider: 's07-provider', model: 's07-model' }, content: [{ type: 'text', text: 's07 model output' }] } } },
    { type: 'user/message', data: { message: { id: 's07-u1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'child prompt with s07-suffix' }] } } },
  ])
  writeS07Child('s07-child-content', [
    session('s07-child-content', { parentSession: 's07-main', origin: 'subagent', delegationDepth: 1 }),
    { type: 'plan/mode', data: { mode: 'continuable', plan: 's07-child-content-plan' } },
    descriptor(),
    { type: 'user/message', data: { message: { id: 's07-c1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'has s07-suffix content' }] } } },
  ])
  writeS07Child('s07-child-attempted', [
    session('s07-child-attempted', { parentSession: 's07-main', origin: 'subagent', delegationDepth: 1 }),
    { type: 'plan/mode', data: { mode: 'continuable', plan: 's07-child-attempted-plan' } },
    descriptor(),
    { type: 'request/header', data: { config: { provider: 's07-direct-provider', model: 's07-direct-model' } } },
  ])
  writeS07Child('s07-child-nolog', [
    session('s07-child-nolog', { parentSession: 's07-main', origin: 'subagent', delegationDepth: 1 }),
    { type: 'plan/mode', data: { mode: 'continuable', plan: 's07-child-nolog-plan' } },
    descriptor(),
  ])
  writeS07Child('s07-child-oneshot', [
    session('s07-child-oneshot', { parentSession: 's07-main', origin: 'subagent', delegationDepth: 1 }),
    { type: 'subagent/descriptor', data: { mode: 'one-shot' } },
  ])
  writeS07Child('s07-child-orphan', [
    session('s07-child-orphan', { parentSession: 's07-main', origin: 'subagent', delegationDepth: 1 }),
    { type: 'plan/mode', data: { mode: 'continuable', plan: 's07-child-orphan-plan' } },
    descriptor(),
  ])
  writeS07Child('s07-child-dangling', [
    session('s07-child-dangling', { parentSession: 's07-main', origin: 'subagent', delegationDepth: 1 }),
    { type: 'plan/mode', data: { mode: 'continuable', plan: 's07-child-dangling-plan' } },
    descriptor(),
  ])
  writeS07Child('s07-child-misparent', [
    session('s07-child-misparent', { parentSession: 'other-main', origin: 'subagent', delegationDepth: 1 }),
    { type: 'plan/mode', data: { mode: 'continuable', plan: 's07-child-misparent-plan' } },
    descriptor(),
  ])
  const s07Args = idSessionArgs('s07-main', s07Workspace, '--discover-children')
  const s07 = runScript(STEP07, s07Args, { PLANNER_PROMPT_SUFFIX: 's07-suffix' })
  check('S07 新夹具 attempted route 三栏与 REQUEST/CONTEXT、MODEL/SELECTION 行齐全', s07.status === 0 && s07.output.includes('A42 attempted route index headers=1 contexts=1 selections=1') && s07.output.includes('REQUEST/CONTEXT attempted route provider=s07-provider model=s07-model contextWindow=64000') && s07.output.includes('MODEL/SELECTION attempted route fields=["model","provider","reason"]'))
  check('S07 新夹具 child-ok verified-injection 且 actual provenance 分栏保留（覆盖原待办 S07-4；attempted-only 半条由下一行断言覆盖）', s07.output.includes('suffix判定=verified-injection') && s07.output.includes('ASSISTANT/MESSAGE actual provenance source.kind=model provider=s07-provider model=s07-model') && s07.output.includes('模型证据等级=actual-provenance'))
  const s07Full = runScript(STEP07, [...s07Args, '--full'], { PLANNER_PROMPT_SUFFIX: 's07-suffix' })
  check('S07 直接/嵌套 header 的 compact 和 full 都保留 resolved provider/model', s07.status === 0 && s07Full.status === 0 && s07.output.includes('REQUEST/HEADER attempted route provider=s07-direct-provider model=s07-direct-model') && s07.output.includes('REQUEST/HEADER attempted route provider=s07-provider model=s07-model') && s07Full.output.includes('request/header.data.header.config.provider=s07-direct-provider request/header.data.header.config.model=s07-direct-model') && s07Full.output.includes('request/header.data.header.config.provider=s07-provider request/header.data.header.config.model=s07-model'))
  // 夹具分级分布（7 child compact）：attempted-only=2（child-attempted + child-dangling，后者无 complete link 也仅记 attempted）、no-log=2（child-nolog + child-orphan）、content-only=1（child-content）；无 link 降级句=3（attempted/nolog/orphan）。
  check('S07 缺口 attempted-only 等级如实呈现', countOf(s07.output, 'suffix判定=attempted-only') === 2 && s07.output.includes('模型证据等级=attempted-only'))
  check('S07 缺口 no-log 等级如实呈现', countOf(s07.output, 'suffix判定=no-log') === 2 && s07.output.includes('模型证据等级=no-log'))
  check('S07 缺口 content-only（父 prompt 含 suffix）不升级', countOf(s07.output, 'suffix判定=content-only') === 1)
  check('S07 缺口 one-shot role=非pro规划 且 suffix判定=not-applicable', s07.output.includes('descriptor.mode=one-shot role=非pro规划') && s07.output.includes('父工具关联：subagent_review') && s07.output.includes('complete=yes') && s07.output.includes('suffix判定=not-applicable'))
  check('S07-1 正例 child 父归属自述一致', s07.output.includes('child谱系：parentSession=s07-main origin=subagent delegationDepth=1 descriptor.mode=continuable role=pro规划'))
  check('S07-1 反例错 parentSession 的 child 不被发现', !s07.output.includes('s07-child-misparent') && s07.output.includes('直接 child=7'))
  check('S07-2 正例 orphan 无 link 降级 role-evidence-insufficient', countOf(s07.output, '父工具关联：role-evidence-insufficient（无可关联 parent call/result child ID）') === 3 && s07.output.includes('role-evidence-insufficient'))
  check('S07-2 反例 dangling 无 complete link 不越级 + S07-6 无歧义 count=0', s07.output.includes('child ID=s07-child-dangling complete=no') && s07.output.includes('A44 parent association ambiguity count=0'))
  const step07BadJson = runScript(STEP07, idSessionArgs('g5-bad-json-main', join(sessionsRoot, 'g5-bad-json-workspace')), { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  const step07BadJsonRaw = writeRawEvidence({ directory: v4EvidenceRoot, baseName: 'step07-bad-json', stdout: step07BadJson.stdout, stderr: step07BadJson.stderr })
  checkRawEvidence('step-07坏JSON raw', step07BadJsonRaw, step07BadJson.stdout, step07BadJson.stderr)
  check('step-07坏JSON退出1且保存非空stderr诊断', step07BadJson.status === 1 && step07BadJson.stderr !== '' && step07BadJson.output.includes('L2') && step07BadJson.output.includes('INCOMPLETE'))
  const step07BadFrame = runScript(STEP07, idSessionArgs('g5-truncated-main', join(sessionsRoot, 'g5-truncated-workspace')), { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
  const step07BadFrameRaw = writeRawEvidence({ directory: v4EvidenceRoot, baseName: 'step07-bad-frame', stdout: step07BadFrame.stdout, stderr: step07BadFrame.stderr })
  checkRawEvidence('step-07坏帧 raw', step07BadFrameRaw, step07BadFrame.stdout, step07BadFrame.stderr)
  check('step-07坏帧退出1且保存非空stderr诊断', step07BadFrame.status === 1 && step07BadFrame.stderr !== '' && step07BadFrame.output.includes('byte ') && step07BadFrame.output.includes('INCOMPLETE'))
  const stdioProbe = runScript('--eval', ["process.stdout.write('v4-out' + String.fromCharCode(10)); process.stderr.write('v4-err' + String.fromCharCode(10)); process.exitCode = 7"], { DSH_HOST_DEPS_QUIET: '1' })
  checkRawEvidence('纯stdio exit7探针 raw', stdioProbe.raw, stdioProbe.stdout, stdioProbe.stderr)
  const probeStdout = 'v4-out' + String.fromCharCode(10)
  const probeStderr = 'v4-err' + String.fromCharCode(10)
  const probeCombined = probeStdout + probeStderr
  const probeStdoutRaw = stdioProbe.raw?.files?.find((file) => file.channel === 'stdout')
  const probeStderrRaw = stdioProbe.raw?.files?.find((file) => file.channel === 'stderr')
  check('纯stdio exit7探针两流各7bytes/1行且combined14bytes/2行', stdioProbe.status === 7 && stdioProbe.signal === null && stdioProbe.error === undefined && stdioProbe.stdout === probeStdout && stdioProbe.stderr === probeStderr && probeStdoutRaw?.bytes === 7 && probeStdoutRaw?.lines === 1 && probeStdoutRaw?.sha256 === sha256Text(probeStdout) && probeStderrRaw?.bytes === 7 && probeStderrRaw?.lines === 1 && probeStderrRaw?.sha256 === sha256Text(probeStderr) && stdioProbe.raw?.bytes === 14 && stdioProbe.raw?.lines === 2 && stdioProbe.raw?.sha256 === sha256Text(probeCombined))

  const partialRunnerRoot = join(fixtureHome, 'partial-runner')
  const partialPeTest = join(partialRunnerRoot, 'pe-test')
  const partialTools = join(partialPeTest, 'tools')
  const partialShared = join(partialPeTest, '_shared')
  mkdirSync(partialTools, { recursive: true })
  mkdirSync(partialShared, { recursive: true })
  copyFileSync(join(HERE, '一键step测试.mjs'), join(partialTools, '一键step测试.mjs'))
  copyFileSync(join(HERE, '..', '_shared', 'session-finder.mjs'), join(partialShared, 'session-finder.mjs'))
  copyFileSync(join(HERE, '..', '_shared', 'test-output.mjs'), join(partialShared, 'test-output.mjs'))
  copyFileSync(join(HERE, '..', '_shared', 'zstd-frames.mjs'), join(partialShared, 'zstd-frames.mjs'))
  const partialTemp = join(partialRunnerRoot, 'temp')
  const partialTmp = join(partialRunnerRoot, 'tmp')
  const partialTmpDir = join(partialRunnerRoot, 'tmpdir')
  const partialCapture = join(partialRunnerRoot, 'capture')
  mkdirSync(partialTemp, { recursive: true })
  mkdirSync(partialTmp, { recursive: true })
  mkdirSync(partialTmpDir, { recursive: true })
  mkdirSync(partialCapture, { recursive: true })
  const partialStdoutPath = join(partialCapture, 'stdout.log')
  const partialStderrPath = join(partialCapture, 'stderr.log')
  const partialStdoutFd = openSync(partialStdoutPath, 'w')
  const partialStderrFd = openSync(partialStderrPath, 'w')
  let partialChild
  const partialEnv = { ...process.env, TEMP: partialTemp, TMP: partialTmp, TMPDIR: partialTmpDir }
  delete partialEnv.DSH_HOME
  delete partialEnv.DSH_PROFILE
  delete partialEnv.SESSION_ID
  try {
    partialChild = spawnSync(process.execPath, ['--import', pathToFileURL(HOST_PRELOAD).href, join(partialTools, '一键step测试.mjs')], {
      cwd: partialRunnerRoot,
      env: partialEnv,
      stdio: ['ignore', partialStdoutFd, partialStderrFd],
    })
  } finally {
    closeSync(partialStdoutFd)
    closeSync(partialStderrFd)
  }
  const partialStdout = readFileSync(partialStdoutPath, 'utf8')
  const partialStderr = readFileSync(partialStderrPath, 'utf8')
  const partialOutput = partialStdout + partialStderr
  const partialScript = join(partialTools, '一键step测试.mjs')
  const partialPreload = pathToFileURL(HOST_PRELOAD).href
  const partialArgv = [process.execPath, '--import', partialPreload, partialScript]
  const partialError = partialChild?.error === undefined || partialChild?.error === null
    ? null
    : {
        name: partialChild.error.name ?? null,
        code: partialChild.error.code ?? null,
        message: partialChild.error.message ?? String(partialChild.error),
        stack: partialChild.error.stack ?? null,
      }
  const partialRaw = writeRawEvidence({ directory: v4EvidenceRoot, baseName: 'partial-runner', stdout: partialStdout, stderr: partialStderr })
  checkRawEvidence('G5 partial-runner raw', partialRaw, partialStdout, partialStderr)
  const partialEvidence = {
    node: process.execPath,
    preload: partialPreload,
    preloadPath: HOST_PRELOAD,
    script: partialScript,
    args: [],
    scriptArgv: [partialScript],
    argv: partialArgv,
    cwd: partialRunnerRoot,
    DSH_INSTALL_ROOT: partialEnv.DSH_INSTALL_ROOT ?? null,
    status: partialChild?.status ?? null,
    signal: partialChild?.signal ?? null,
    error: partialError,
    raw: { ...partialRaw, combined: { bytes: partialRaw.bytes, lines: partialRaw.lines, sha256: partialRaw.sha256 } },
  }
  v4EvidenceRecords.push(partialEvidence)
  writeFileSync(v4EvidenceIndexPath, JSON.stringify(v4EvidenceRecords, null, 2) + '\n')
  if (output.mode === 'full') console.log('V4_CHILD_EVIDENCE ' + JSON.stringify(partialEvidence))
  const partialReportsDir = join(partialPeTest, 'reports')
  const partialReports = existsSync(partialReportsDir) ? readdirSync(partialReportsDir).filter((name) => name.endsWith('.md')).sort() : []
  const partialMainReport = partialReports.find((name) => readFileSync(join(partialReportsDir, name), 'utf8').includes('## 一、自动判定项'))
  const partialReportText = partialMainReport === undefined ? partialOutput : readFileSync(join(partialReportsDir, partialMainReport), 'utf8')
  const partialAutoStart = partialReportText.indexOf('## 一、自动判定项')
  const partialAutoEnd = partialReportText.indexOf('## 二、人眼项', partialAutoStart)
  const partialAutoSection = partialAutoStart >= 0 && partialAutoEnd > partialAutoStart ? partialReportText.slice(partialAutoStart, partialAutoEnd) : ''
  const partialAutoRows = partialAutoSection.split(/\r?\n/).filter((line) => /^\| [^|]+\.mjs \|/.test(line))
  const partialAutoFiles = partialAutoRows.map((line) => line.split('|')[1].trim())
  const partialThree = ['step-06-08-v4取证回归.mjs', 'step-01-预设完整性.mjs', 'step-01-设置页配置.mjs']
  check('G5 partial-runner 子进程退出0', partialChild?.status === 0, 'status=' + String(partialChild?.status) + '; output=' + partialOutput.slice(0, 1200))
  check('G5 partial-runner 无 index.js', !existsSync(join(partialRunnerRoot, 'index.js')), 'index.js=' + String(existsSync(join(partialRunnerRoot, 'index.js'))))
  check('G5 partial-runner AUTO报告表非空、无重复且每行标记未执行', partialAutoFiles.length > 0 && new Set(partialAutoFiles).size === partialAutoFiles.length && partialAutoRows.every((line) => line.includes('| 未执行 |')), 'rows=' + String(partialAutoRows.length) + '；files=' + partialAutoFiles.join(',') + '；reports=' + partialReports.join(',') + '；output=' + partialOutput.slice(0, 1200) + '；' + partialAutoRows.join(' || '))
  check('G5 partial-runner 三项仓库依赖未进入spawn', partialThree.every((file) => partialAutoRows.some((line) => line.includes('| ' + file + ' | 未执行 |') && line.includes('需完整目录'))), partialAutoRows.join(' || '))

  const oldCases = [
    ['v3', 'v3-workspace', 'v3-main', 'session.v3.jsonl.zstd'],
    ['旧命名', 'legacy-workspace', 'legacy-main', 'session.jsonl.zstd'],
  ]
  for (const [label, workspaceName, dirName, fileName] of oldCases) {
    const oldDir = join(sessionsRoot, workspaceName, dirName)
    writeSession(oldDir, fileName, [session(dirName)])
    const oldSelectionArgs = idSessionArgs(dirName, join(sessionsRoot, workspaceName))
    const old06 = runScript(STEP06, oldSelectionArgs)
    const old07 = runScript(STEP07, oldSelectionArgs, { PLANNER_PROMPT_SUFFIX: 'fixture-suffix' })
    for (const [toolName, outcome] of [['step-06', old06], ['step-07', old07]]) {
      check(toolName + ' 拒绝' + label + '日志并返回非零', outcome.status !== 0 && outcome.output.includes('仅支持 v4 会话日志'))
    }
  }
} catch (error) {
  const executedBeforeAbort = pass + fail + fidelity
  fail += 1
  incompleteAssertions = 1
  output.error('FAIL  fixture harness exception：' + (error instanceof Error ? error.message : String(error)))
  output.error('INCOMPLETE  夹具异常中断，后续断言未执行完毕：最后执行到「' + lastAssertionLabel + '」，已执行断言 ' + String(executedBeforeAbort) + ' 条（含保真）；至少 1 条断言未完成（动态展开数量不作静态估算）')
} finally {
  try {
    writeFileSync(v4EvidenceIndexPath, JSON.stringify(v4EvidenceRecords, null, 2) + '\n')
  } finally {
    v4Fixture.cleanup()
    cleaned = !existsSync(v4Fixture.root) && !existsSync(v4Fixture.capture) && !existsSync(v4Fixture.temp) && !existsSync(fixtureHome)
  }
}
check('fixture finally 清理整个fixture根及capture/temp兄弟目录', cleaned)
// 保真断言口径与 checkFidelity 实现一致：成功只计入 fidelity 独立赛道、不计入通过数 pass；失败已计入 fail。
output.emit('保真断言（独立赛道 fidelity：如实呈现即计入此数，不计入通过 pass；失败另计 fail）：' + String(fidelity))
output.summary(pass, fail, incompleteAssertions > 0 ? { incomplete: incompleteAssertions } : {})
process.exitCode = fail === 0 ? 0 : 1
