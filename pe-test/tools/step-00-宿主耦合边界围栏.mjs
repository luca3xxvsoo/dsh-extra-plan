#!/usr/bin/env node
// step-00-宿主耦合边界围栏.mjs — 宿主耦合边界静态围栏（纯 W：只读扫描 + 打印结论）
// 硬约束：只 import 内置模块；不 import @deepseek-ai/*；不 spawn 子进程；不写盘；
//         不依赖 DSH_INSTALL_ROOT / host-preload / preload 注入的环境；不解析命令行选项。
// 输出合同：末行严格匹配 ^通过 (\d+), 失败 (\d+)$；失败数 > 0 时退出码 1，否则 0。
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = fileURLToPath(new URL('../..', import.meta.url))

// 扫描范围：index.js 与 lib 下全部 .js（递归）。lib/host/** 前缀在 R1-R4 一律免检（A 阶段预留）。
const HOST_SCOPE_FILE = 'lib/host'
const HOST_SCOPE_PREFIX = 'lib/host/'
const HOST_PACKAGE_PREFIX = '@deepseek-ai/'

// R3 正则族：按 get/on/effect/inject 四元组分文件计数。
const R3_KEYS = ['get', 'on', 'effect', 'inject']
const R3_RULES = [
  { key: 'get', re: /ctx\.get\(/g, label: 'ctx.get(' },
  { key: 'on', re: /ctx\.on\(/g, label: 'ctx.on(' },
  { key: 'effect', re: /ctx\.effect\(/g, label: 'ctx.effect(' },
  { key: 'inject', re: /\binject\s*[:=]\s*\[/g, label: 'inject 数组声明' },
]

// dispatchNote 基线（主会话独立统计复核，逐项字面量固定）：任何漂移都必须先改本表再改代码，
// 禁止用台账编号字符串或 Markdown 表格反推数值。
const BASELINE = {
  R1: {
    // 宿主包静态 import 包级白名单（同时约束文件级说明符多重集）。
    hostPackages: ['@deepseek-ai/dsh-llm', '@deepseek-ai/schemastery'],
    whitelist: {
      'index.js': ['@deepseek-ai/dsh-llm', '@deepseek-ai/schemastery'],
      'lib/model-routing.js': ['@deepseek-ai/dsh-llm'],
      'lib/planner-budget.js': ['@deepseek-ai/dsh-llm'],
      'lib/settings.js': ['@deepseek-ai/schemastery'],
    },
  },
  R2: {
    // createRequire 白名单：标识符出现次数（import 声明 1 处 + 调用 1 处 = 2）。
    whitelist: {
      'lib/assembly-presentation.js': 2,
      'lib/preset-sync.js': 2,
      'lib/preset-yaml.js': 2,
    },
  },
  R3: {
    // 四元组顺序固定为 get/on/effect/inject；合计 get 17 / on 11 / effect 7 / inject 4 = 39。
    whitelist: {
      'index.js': [11, 11, 1, 1],
      'lib/settings.js': [1, 0, 3, 1],
      'lib/client.js': [0, 0, 3, 1],
      'lib/agent-session.js': [1, 0, 0, 0],
      'lib/assembly-presentation.js': [1, 0, 0, 0],
      'lib/live-config.js': [1, 0, 0, 0],
      'lib/preset-sync.js': [1, 0, 0, 0],
      'lib/runtime-lifecycle.js': [1, 0, 0, 0],
      'lib/client-carrier.js': [0, 0, 0, 1],
    },
    total: { get: 17, on: 11, effect: 7, inject: 4 },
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
    // 排除项：agent/* 与 tools/* 钩子名（已被 R3 的 ctx.on( 计数覆盖）、内部钩子名与血缘行。
    excludedHooks: [
      'agent/created',
      'agent/pre-step',
      'agent/request-error',
      'agent/disposed',
      'agent/request',
      'agent/inbox/claimed',
      'agent/error',
      'system-prompt/assemble',
      'tools/pre-execute',
      'tools/post-execute',
      'model/selection',
      'internal/update',
      'plugin-manager/operation',
      'agent-preset/selected',
    ],
    // 基线：index.js 5、lib/gate-decisions.js 7、lib/planner-budget.js 4、lib/usage-ledger.js 5、
    //       lib/agent-runtime.js 1、lib/agent-session.js 1（逐事件分解，合计与基线总数一致）。
    whitelist: {
      'index.js': { 'user/message': 2, 'developer/message': 1, 'request/header': 1, 'turn/end': 1 },
      'lib/gate-decisions.js': {
        'tool/call': 3,
        'tool/result': 1,
        'user/message': 1,
        'tool/ptc-dispatch-start': 1,
        'tool/ptc-dispatch': 1,
      },
      'lib/planner-budget.js': { 'tool/call': 1, 'tool/result': 1, 'user/message': 2 },
      'lib/usage-ledger.js': { 'assistant/message': 2, 'request/header': 3 },
      'lib/agent-runtime.js': { 'sandbox/mode': 1 },
      'lib/agent-session.js': { 'subagent/descriptor': 1 },
    },
  },
  R5: {
    // 零触点 23 文件：R1-R4 全部必须 0 命中。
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
      'lib/usage-ledger-worker.js',
    ],
  },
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
  return file === HOST_SCOPE_FILE || file.startsWith(HOST_SCOPE_PREFIX)
}

function isImportLine(line) {
  return /^\s*import\b/.test(line) || /\bfrom\s*['"]/.test(line) || /\bimport\s*\(\s*['"]/.test(line)
}

// 逐行扫描：只记录命中事实（行号 + 原文），不做断言、不读环境。
function scanOne(file, text) {
  const lines = String(text).split(/\r?\n/)
  const imports = []
  const createRequires = []
  const r3Hits = []
  const r4Hits = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const lineNo = index + 1
    if (line.indexOf(HOST_PACKAGE_PREFIX) >= 0) {
      const specs = line.match(/['"](@deepseek-ai\/[^'"]+)['"]/g)
      if (specs !== null && isImportLine(line)) {
        for (const raw of specs) imports.push({ spec: raw.slice(1, -1), line: lineNo, text: line.trim() })
      }
    }
    if (line.indexOf('createRequire') >= 0) {
      const count = (line.match(/createRequire\b/g) || []).length
      for (let n = 0; n < count; n += 1) createRequires.push({ line: lineNo, text: line.trim() })
    }
    if (line.indexOf('ctx.') >= 0 || line.indexOf('inject') >= 0) {
      for (const rule of R3_RULES) {
        const hits = line.match(rule.re)
        if (hits === null) continue
        for (let n = 0; n < hits.length; n += 1) r3Hits.push({ key: rule.key, label: rule.label, line: lineNo, text: line.trim() })
      }
    }
    if (line.indexOf('/') >= 0) {
      EVENT_TOKEN_RE.lastIndex = 0
      let match = EVENT_TOKEN_RE.exec(line)
      while (match !== null) {
        const token = match[1]
        if (BASELINE.R4.excludedHooks.indexOf(token) < 0 && BASELINE.R4.events.indexOf(token) >= 0) {
          r4Hits.push({ event: token, line: lineNo, text: line.trim() })
        }
        match = EVENT_TOKEN_RE.exec(line)
      }
    }
  }
  return { file, imports, createRequires, r3Hits, r4Hits }
}

// 带引号精确 token（含反引号），避免 tool/ptc-dispatch 吸收 tool/ptc-dispatch-start。
const EVENT_TOKEN_RE = /['"\u0060]([A-Za-z0-9_.\/-]+)['"\u0060]/g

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

function checkR1(scanned) {
  const failures = []
  const whitelist = BASELINE.R1.whitelist
  const expectedFiles = Object.keys(whitelist)
  for (const entry of scanned.values()) {
    if (isHostScoped(entry.file)) continue
    for (const item of entry.imports) {
      if (BASELINE.R1.hostPackages.indexOf(item.spec) < 0) {
        failures.push(failureOf('R1', entry.file, item.line, '宿主包未在 R1 包清单登记：' + item.spec, item.text))
      }
    }
    const expected = expectedFiles.indexOf(entry.file) >= 0 ? whitelist[entry.file].slice() : []
    const diff = multisetDiff(entry.imports.map((item) => item.spec), expected)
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

function checkR2(scanned) {
  const failures = []
  const whitelist = BASELINE.R2.whitelist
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

function checkR3(scanned) {
  const failures = []
  const whitelist = BASELINE.R3.whitelist
  const total = { get: 0, on: 0, effect: 0, inject: 0 }
  for (const entry of scanned.values()) {
    if (isHostScoped(entry.file)) continue
    const actual = R3_KEYS.map((key) => entry.r3Hits.filter((hit) => hit.key === key).length)
    for (let index = 0; index < R3_KEYS.length; index += 1) total[R3_KEYS[index]] += actual[index]
    const listed = Object.prototype.hasOwnProperty.call(whitelist, entry.file)
    if (!listed) {
      if (actual.some((value) => value > 0)) {
        for (const hit of entry.r3Hits) {
          failures.push(failureOf('R3', entry.file, hit.line, '非白名单文件出现 ' + hit.label + ' 命中（基线 0）', hit.text))
        }
      }
      continue
    }
    const expected = whitelist[entry.file]
    if (actual.join('/') !== expected.join('/')) {
      const first = entry.r3Hits.length > 0 ? entry.r3Hits[0] : { line: 0, text: '' }
      failures.push(failureOf('R3', entry.file, first.line, '四元组 get/on/effect/inject = ' + actual.join('/') + '，基线 ' + expected.join('/'), first.text))
    }
  }
  for (const file of Object.keys(whitelist)) {
    if (!scanned.has(file)) failures.push(failureOf('R3', file, 0, '基线白名单文件未出现在扫描范围', ''))
  }
  for (const key of R3_KEYS) {
    if (total[key] !== BASELINE.R3.total[key]) {
      failures.push(failureOf('R3', '（全部文件合计）', 0, '四正则 ' + key + ' 合计 ' + total[key] + '，基线 ' + BASELINE.R3.total[key], ''))
    }
  }
  return failures
}

function checkR4(scanned) {
  const failures = []
  const whitelist = BASELINE.R4.whitelist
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

function checkR5(scanned) {
  const failures = []
  for (const file of BASELINE.R5.zeroTouchFiles) {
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

// 纯函数：入参是可注入的 [路径, 文本] 列表（路径用 / 分隔、相对仓库根）；不做 IO、不读环境、不写盘。
function analyze(sources) {
  const list = Array.isArray(sources) ? sources : []
  const scanned = new Map()
  for (const entry of list) {
    if (!Array.isArray(entry) || entry.length < 2) continue
    const file = normalizePath(entry[0])
    if (!isScannedPath(file)) continue
    scanned.set(file, scanOne(file, entry[1] === undefined || entry[1] === null ? '' : String(entry[1])))
  }
  const rules = [
    { id: 'R1', title: '宿主包静态 import 白名单', failures: checkR1(scanned) },
    { id: 'R2', title: 'createRequire 白名单', failures: checkR2(scanned) },
    { id: 'R3', title: '宿主读取点四元组基线', failures: checkR3(scanned) },
    { id: 'R4', title: '宿主事件字面量基线', failures: checkR4(scanned) },
    { id: 'R5', title: '零触点文件', failures: checkR5(scanned) },
  ]
  const checks = rules.map((rule) => ({ id: rule.id, title: rule.title, ok: rule.failures.length === 0, failures: rule.failures }))
  const failures = []
  for (const check of checks) {
    for (const item of check.failures) {
      failures.push({ rule: check.id, file: item.file, line: item.line, message: item.message, text: item.text })
    }
  }
  return { rules: rules.map((rule) => rule.id), scanned: scanned.size, checks, failures }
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
function r3Lines(get, on, effect, inject) {
  const lines = []
  for (let index = 0; index < get; index += 1) lines.push("const read" + index + " = ctx.get('k" + index + "')")
  for (let index = 0; index < on; index += 1) lines.push("ctx.on('hook" + index + "', function () {})")
  for (let index = 0; index < effect; index += 1) lines.push('ctx.effect(function () {})')
  for (let index = 0; index < inject; index += 1) lines.push("export const inject = ['svc" + index + "']")
  return lines
}

function synthWorld() {
  const world = []
  const put = (file, lines) => world.push([file, lines.concat(['']).join('\n')])
  put('index.js', [
    "import { llm } from '@deepseek-ai/dsh-llm'",
    "import { Schema } from '@deepseek-ai/schemastery'",
  ].concat(r3Lines(11, 11, 1, 1)).concat([
    "const seen = ['user/message', 'user/message', 'developer/message', 'request/header', 'turn/end']",
  ]))
  put('lib/model-routing.js', [
    "import { route } from '@deepseek-ai/dsh-llm'",
    'export const pick = function () { return 1 }',
  ])
  put('lib/planner-budget.js', [
    "import { budget } from '@deepseek-ai/dsh-llm'",
    "const seen = ['tool/call', 'tool/result', 'user/message', 'user/message']",
  ])
  put('lib/settings.js', [
    "import { Schema } from '@deepseek-ai/schemastery'",
  ].concat(r3Lines(1, 0, 3, 1)))
  put('lib/client.js', r3Lines(0, 0, 3, 1))
  put('lib/agent-session.js', ["const seen = ['subagent/descriptor']"].concat(r3Lines(1, 0, 0, 0)))
  put('lib/assembly-presentation.js', [
    "import { createRequire } from 'node:module'",
    'const requireFromAnchor = createRequire(import.meta.url)',
  ].concat(r3Lines(1, 0, 0, 0)))
  put('lib/live-config.js', r3Lines(1, 0, 0, 0))
  put('lib/preset-sync.js', [
    "import { createRequire } from 'node:module'",
    'const requireFromPreset = createRequire(import.meta.url)',
  ].concat(r3Lines(1, 0, 0, 0)))
  put('lib/runtime-lifecycle.js', r3Lines(1, 0, 0, 0))
  put('lib/client-carrier.js', r3Lines(0, 0, 0, 1))
  put('lib/preset-yaml.js', [
    "import { createRequire } from 'node:module'",
    'const requireFromYaml = createRequire(import.meta.url)',
  ])
  put('lib/gate-decisions.js', [
    "const seen = ['tool/call', 'tool/call', 'tool/call', 'tool/result', 'user/message', 'tool/ptc-dispatch-start', 'tool/ptc-dispatch']",
  ])
  put('lib/usage-ledger.js', [
    "const seen = ['assistant/message', 'assistant/message', 'request/header', 'request/header', 'request/header']",
  ])
  put('lib/agent-runtime.js', ["const seen = ['sandbox/mode']"])
  for (const file of BASELINE.R5.zeroTouchFiles) put(file, ['export const bound = "none"'])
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
  const cases = [
    { name: '合成世界全绿（R1-R5 基线自洽）', sources: base, expect: [] },
    {
      name: '零触点文件注入 ctx.get( 判红（R3/R5）',
      sources: injectLines(base, 'lib/save-contract.js', ["const leak = ctx.get('svc')"]),
      expect: ['R3', 'R5'],
    },
    {
      name: '域逻辑文件新增宿主包 import 判红（R1/R5）',
      sources: injectLines(base, 'lib/gate-words.js', ["import { helper } from '@deepseek-ai/dsh-tool-x'"]),
      expect: ['R1', 'R5'],
    },
    {
      name: '域逻辑文件新增宿主事件字面量判红（R4/R5）',
      sources: injectLines(base, 'lib/log-retention.js', ["const EVENT_NAME = 'tool/call'"]),
      expect: ['R4', 'R5'],
    },
    {
      name: '域逻辑文件新增 createRequire 判红（R2/R5）',
      sources: injectLines(base, 'lib/path-policy.js', ['const extraRequire = createRequire(import.meta.url)']),
      expect: ['R2', 'R5'],
    },
    {
      name: 'lib/host/** 在 R1-R4 免检（宿主触点不报）',
      sources: injectLines(base, 'lib/host/probe.js', [
        "import { probe } from '@deepseek-ai/dsh-probe'",
        "const hostRead = ctx.get('host')",
        "const hostEvent = 'turn/end'",
      ]),
      expect: [],
    },
    {
      name: '白名单文件计数漂移判红（R3）',
      sources: injectLines(base, 'index.js', ["const drift = ctx.get('extra')"]),
      expect: ['R3'],
    },
    {
      name: '零触点基线文件缺失判红（R5）',
      sources: removeFile(base, 'lib/sdk-text-cache.js'),
      expect: ['R5'],
    },
    {
      name: 'R4 排除项钩子名不触发（agent/* 与 agent-preset/selected）',
      sources: injectLines(base, 'lib/runtime-diagnostics.js', [
        "const HOOK = 'agent/created'",
        "const STEP = 'agent/pre-step'",
        "const LINEAGE = 'agent-preset/selected'",
      ]),
      expect: [],
    },
  ]
  return cases
}

function runSelfTests() {
  const cases = selfTestCases()
  const items = []
  for (const testCase of cases) {
    let result
    try {
      result = analyze(testCase.sources)
    } catch (error) {
      items.push({ name: '自测：' + testCase.name, ok: false, failures: [failureOf('自测', testCase.name, 0, 'analyze 抛出异常：' + String(error && error.message ? error.message : error), '')] })
      continue
    }
    const actualRules = result.checks.filter((check) => !check.ok).map((check) => check.id).sort()
    const expectedRules = testCase.expect.slice().sort()
    if (actualRules.join(',') === expectedRules.join(',')) {
      items.push({ name: '自测：' + testCase.name, ok: true, failures: [] })
      continue
    }
    items.push({
      name: '自测：' + testCase.name,
      ok: false,
      failures: [failureOf('自测', testCase.name, 0, '期望失败规则 [' + expectedRules.join(',') + ']，实际 [' + actualRules.join(',') + ']', '')],
    })
  }
  return items
}

function formatFailure(item) {
  const location = item.line > 0 ? item.file + ':' + item.line : item.file
  const source = item.text === '' ? '' : '；原文：' + item.text
  return '- [规则 ' + item.rule + '] ' + location + ' ' + item.message + source
}

function main() {
  const note = '（纯 W 只读静态扫描：不 spawn、不写盘、不依赖 DSH_INSTALL_ROOT/host-preload）'
  let sources
  try {
    sources = collectSources(REPO_ROOT)
  } catch (error) {
    console.log('宿主耦合边界围栏：扫描范围读取失败：' + String(error && error.message ? error.message : error))
    console.log('通过 0, 失败 1')
    process.exitCode = 1
    return
  }
  const result = analyze(sources)
  const selfTests = runSelfTests()
  const items = []
  for (const check of result.checks) items.push({ name: '规则 ' + check.id + '（' + check.title + '）', ok: check.ok, failures: check.failures })
  for (const test of selfTests) items.push({ name: test.name, ok: test.ok, failures: test.failures })
  const pass = items.filter((item) => item.ok).length
  const fail = items.length - pass
  console.log('宿主耦合边界围栏：扫描 ' + result.scanned + ' 个文件（index.js + lib/**/*.js），规则 ' + result.rules.join('/') + '，自测 ' + selfTests.length + ' 组' + note)
  if (fail > 0) {
    console.log('失败明细：')
    for (const item of items) {
      if (item.ok) continue
      for (const detail of item.failures) console.log(formatFailure(detail))
    }
  }
  console.log('通过 ' + pass + ', 失败 ' + fail)
  process.exitCode = fail === 0 ? 0 : 1
}

main()
