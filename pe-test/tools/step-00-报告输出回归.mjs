import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { getWorkspaceRoot, makeFixtureDir } from '../_shared/workspace-paths.mjs'
import { result as toolResult } from '../_shared/session-fixture.mjs'
import { collectTestAnomalies, enterTestCli } from '../_shared/test-cli-report.mjs'
import { createOutput } from '../_shared/test-output.mjs'

enterTestCli(import.meta.url)

const output = createOutput()
let passed = 0
let failed = 0
function check(label, body) {
  try {
    body()
    passed++
    output.assertion(true, label, true, true)
  } catch (error) {
    failed++
    output.assertion(false, label, true, error instanceof Error ? error.message : String(error))
    console.error(error instanceof Error ? error.stack : error)
  }
}

const ROOT = getWorkspaceRoot()
const RUNNER = '一键step测试.mjs'
const CASE = '合成分项.mjs'
const NUMBER = 61
const BODY = [
  "import { appendFileSync } from 'node:fs'",
  "import { createOutput } from '../_shared/test-output.mjs'",
  "import { enterTestCli } from '../_shared/test-cli-report.mjs'",
  'enterTestCli(import.meta.url, { host: true })',
  "appendFileSync(process.env.TEST_VISITS, 'body\\n')",
  'const output = createOutput()',
  "output.emit('ordinary details that are not errors')",
  'for (let i = 1; i <= 61; i++) {',
  "  output.assertion(false, 'case-' + i, true, 'DETAIL-TAIL-' + 'x'.repeat(650) + '-tail-' + i)",
  '}',
  'output.summary(0, 61)',
  'process.exitCode = 1',
].join('\n') + '\n'

function execute(captureRoot, executable, args = [], envPatch = {}, timeout = 30000) {
  const capture = mkdtempSync(join(captureRoot, 'run-'))
  const stdout = join(capture, 'stdout.log')
  const stderr = join(capture, 'stderr.log')
  const outFd = openSync(stdout, 'wx')
  const errFd = openSync(stderr, 'wx')
  const env = { ...process.env }
  for (const key of ['DSH_HOME', 'DSH_PROFILE', 'SESSION_ID', 'DSH_INSTALL_ROOT', 'DSH_TEST_RAW_ENTRY', 'DSH_TEST_DIAGNOSTICS']) delete env[key]
  Object.assign(env, envPatch)
  let child
  try { child = spawnSync(process.execPath, [executable, ...args], { env, stdio: ['ignore', outFd, errFd], timeout }) }
  finally { closeSync(outFd); closeSync(errFd) }
  return { ...child, stdout: readFileSync(stdout, 'utf8'), stderr: readFileSync(stderr, 'utf8') }
}

function makeProject(fixture) {
  const root = join(fixture.root, 'project')
  const copy = (name) => { const path = join(root, name); mkdirSync(dirname(path), { recursive: true }); copyFileSync(join(ROOT, name), path) }
  for (const f of ['lib/path-policy.js', 'pe-test/_shared/test-output.mjs', 'pe-test/_shared/test-cli-report.mjs', 'pe-test/_shared/workspace-paths.mjs']) copy(f)
  writeFileSync(join(root, 'index.js'), '')
  writeFileSync(join(root, 'cordis.patch.yml'), '')
  writeFileSync(join(root, 'package.json'), '{"name":"dsh-extra-plan","type":"module"}')
  writeFileSync(join(root, 'pe-test/_shared/host-preload.mjs'), '// isolate the output contract from real installed code\n')
  const tools = join(root, 'pe-test/tools')
  mkdirSync(tools)
  const runner = readFileSync(join(ROOT, 'pe-test/tools', RUNNER), 'utf8')
  const autoBlock = /const AUTO = \[[\s\S]*?\n\]/ug
  const rows = [...runner.matchAll(autoBlock)]
  assert.equal(rows.length, 1)
  const rewritten = runner.replace(autoBlock, 'const AUTO = [["' + CASE + '", ""]\n]')
  assert.notEqual(rewritten, runner)
  assert.equal(rewritten.includes('step-00-报告输出回归.mjs'), false)
  writeFileSync(join(tools, RUNNER), rewritten)
  writeFileSync(join(tools, CASE), BODY)
  return { root, runner: join(tools, RUNNER), direct: join(tools, CASE), visits: join(fixture.capture, 'visits.txt') }
}

function reportPath(stdout) { return /^完整报告：(.*)$/mu.exec(stdout)?.[1].trim() }
function checkBrief(result, expectedSummary) {
  assert.ifError(result.error)
  assert.equal(result.status, 1, result.stderr + result.stdout)
  assert.match(result.stdout, expectedSummary)
  assert.equal(result.stderr, '')
  const ids = [...result.stdout.matchAll(/case-(\d+)\b/gu)].map((m) => Number(m[1]))
  assert.deepEqual(ids, Array.from({ length: NUMBER }, (_, i) => i + 1))
  assert.doesNotMatch(result.stdout, /ordinary details|OUTPUT-LIMIT|-tail-61/u)
  const path = reportPath(result.stdout)
  assert.ok(path && existsSync(path))
  const directory = dirname(path)
  const metaName = readdirSync(directory).find((file) => file === '运行详情.json' || file.includes('AUTO-' + CASE.replace('.mjs', '')) && file.endsWith('.meta.json'))
  if (metaName !== '运行详情.json') {
    const reference = /证据=([^ |；]+)/u.exec(readFileSync(path, 'utf8'))?.[1]
    assert.equal(reference, './' + metaName)
    assert.ok(existsSync(join(directory, reference)))
  }
  const meta = JSON.parse(readFileSync(join(directory, metaName), 'utf8'))
  assert.equal(meta.anomalies.length, NUMBER)
  assert.equal(meta.raw.files.length, 2)
  assert.match(readFileSync(meta.raw.files.find((entry) => entry.channel === 'stdout').path, 'utf8'), /ordinary details/u)
  assert.match(readFileSync(meta.raw.files.find((entry) => entry.channel === 'stderr').path, 'utf8'), /-tail-61/u)
}

check('两种真实 CLI 都列出 61 个异常且各执行一次', () => {
  const fixture = makeFixtureDir({ label: 'cli-contract' })
  try {
    const project = makeProject(fixture)
    const env = { DSH_INSTALL_ROOT: project.root, TEST_VISITS: project.visits }
    checkBrief(execute(fixture.capture, project.direct, [], env), /通过 0, 失败 61/u)
    checkBrief(execute(fixture.capture, project.runner, [], env), /自动判定 1 项：通过 0 .*失败 1/u)
    assert.equal(readFileSync(project.visits, 'utf8'), 'body\nbody\n')
  } finally { fixture.cleanup() }
})

check('前置缺失零写入；报告失败没有伪路径；残缺目录保持未执行', () => {
  const fixture = makeFixtureDir({ label: 'cli-boundary' })
  try {
    const p = makeProject(fixture)
    for (const value of [undefined, '   ']) for (const command of [p.direct, p.runner]) {
      const env = value === undefined ? {} : { DSH_INSTALL_ROOT: value }
      const result = execute(fixture.capture, command, [], env)
      assert.ifError(result.error)
      assert.equal(result.status, 1)
      assert.match(result.stderr, /缺少 DSH_INSTALL_ROOT/u)
      assert.equal(reportPath(result.stdout), undefined)
      assert.equal(existsSync(join(p.root, '.extra-plan')), false)
      assert.equal(existsSync(join(p.root, 'pe-test/reports')), false)
    }
    const blocked = join(p.root, 'pe-test/reports')
    writeFileSync(blocked, 'keep')
    const run = execute(fixture.capture, p.direct, [], { DSH_INSTALL_ROOT: p.root, TEST_VISITS: p.visits })
    assert.equal(run.status, 1)
    assert.match(run.stdout, /报告或启动异常.*报告写入/u)
    assert.match(run.stdout, /case-61/u)
    assert.equal(reportPath(run.stdout), undefined)
    assert.equal(readFileSync(blocked, 'utf8'), 'keep')
    const partial = join(fixture.root, RUNNER)
    copyFileSync(p.runner, partial)
    const guard = execute(fixture.capture, partial, [], { DSH_INSTALL_ROOT: p.root })
    assert.equal(guard.status, 0)
    assert.match(guard.stdout, /未执行/u)
    assert.equal(reportPath(guard.stdout), undefined)
  } finally { fixture.cleanup() }
})

check('会话缺省不查数据，且超过旧预算后的异常仍可见', () => {
  const fixture = makeFixtureDir({ label: 'cli-forensic' })
  try {
    const step = join(ROOT, 'pe-test/tools/step-06-真实会话查看.mjs')
    const none = execute(fixture.capture, step)
    assert.equal(none.status, 0)
    assert.match(none.stdout, /NOT-RUN/u)
    assert.doesNotMatch(none.stdout, /未找到|输入错误/u)
    const unauthorized = execute(fixture.capture, step, ['--session-dir', join(dirname(ROOT), '未授权虚拟会话')])
    assert.equal(unauthorized.status, 1)
    assert.match(unauthorized.stdout, /HOST_ROOT_REQUIRED|必须显式提供 hostRoot/u)
    const rows = Array.from({ length: 220 }, () => JSON.stringify({ type: 'request/header', data: { header: {} } }))
    rows.push(JSON.stringify(toolResult('call-end', true, 'after-limit-' + 'x'.repeat(650) + '-detail')))
    rows.push('{last-invalid')
    const exact = join(fixture.root, 'session')
    mkdirSync(exact)
    writeFileSync(join(exact, 'session.v4.jsonl.zstd'), zstdCompressSync(Buffer.from(rows.join('\n') + '\n')))
    const result = execute(fixture.capture, step, ['--session-dir', exact])
    assert.equal(result.status, 1, result.stdout + result.stderr)
    assert.match(result.stdout, /TOOL-ERROR.*call-end.*after-limit-/u)
    assert.match(result.stdout, /INCOMPLETE.*L222.*invalid JSON/u)
    assert.doesNotMatch(result.stdout, /HEADER model|OUTPUT-LIMIT/u)
    const meta = JSON.parse(readFileSync(join(dirname(reportPath(result.stdout)), '运行详情.json'), 'utf8'))
    assert.equal(meta.anomalies.length, 2)
    assert.ok(meta.anomalies.some(({ reason }) => reason.endsWith('-detail')))
  } finally { fixture.cleanup() }
})

check('消息正文不是异常；进程超时和真实错误要可见', () => {
  const result = { status: 0, stderr: Buffer.from('输入错误：真实定位失败\n'), out: 'FAIL  消息正文\nINCOMPLETE  也是正文\n' }
  const entries = collectTestAnomalies('step-07', result, 'HUMAN', true)
  assert.deepEqual(entries.map((item) => item.reason), ['输入错误：真实定位失败'])
  const abnormal = collectTestAnomalies('step', { status: null, timedOut: true, error: { code: 'ETIMEDOUT' } }, '失败')
  assert.equal(abnormal.length, 1)
  assert.match(abnormal[0].reason, /ETIMEDOUT/u)
})

output.summary(passed, failed)
process.exitCode = failed === 0 ? 0 : 1
