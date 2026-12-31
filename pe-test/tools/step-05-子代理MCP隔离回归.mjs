import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createIsolatedEnv, makeFixtureDir } from '../_shared/workspace-paths.mjs'
import { registerHostDeps } from '../_shared/host-deps.mjs'
import { enterTestCli } from '../_shared/test-cli-report.mjs'
import { createOutput } from '../_shared/test-output.mjs'
import { ROLE_IDS } from '../../lib/role-contract.js'

enterTestCli(import.meta.url, { host: true })
const output = createOutput()
const provider = 'mcp-isolation-fixture'
const model = 'controlled'
const ordinary = 'fixture_ordinary'
const eager = 'mcp__isolation__eager'
const loader = 'mcp__isolation__load_tools'
const late = 'mcp__isolation__late'
const resourceNames = ['list_mcp_resources', 'list_mcp_resource_templates', 'read_mcp_resource']
const sensitive = [eager, loader, ...resourceNames]
const markerSections = [
  ['mcp:isolation', 'FIXTURE_MCP_SERVER_TEXT'],
  ['mcp:isolation:tools', 'FIXTURE_MCP_LOADER_TEXT'],
  ['mcp-resource-servers', 'FIXTURE_MCP_RESOURCE_TEXT'],
]
const input = { type: 'object', properties: {}, additionalProperties: false }
let pass = 0
let fail = 0
function check(condition, label, actual) {
  if (condition) pass++
  else fail++
  output.assertion(condition, label, true, condition ? true : actual)
}

const fixture = makeFixtureDir({ label: 'mcp-isolation' })
const installAnchor = join(process.env.DSH_INSTALL_ROOT, 'node_modules/@deepseek-ai/dsh/package.json')
const isolated = createIsolatedEnv({ fixture, extra: { DSH_PROFILE: 'mcp-isolation-fixture', DSH_EXTRA_PLAN_CONFIG_PATH: undefined } })
const envKeys = ['DSH_HOME', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'XDG_CACHE_HOME', 'DSH_EXTRA_PLAN_CAPTURE_DIR', 'DSH_EXTRA_PLAN_REPORT_DIR', 'TEMP', 'TMP', 'TMPDIR', 'DSH_PROFILE', 'DSH_EXTRA_PLAN_CONFIG_PATH']
const prior = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]))
for (const key of envKeys) {
  if (isolated[key] === undefined) delete process.env[key]
  else process.env[key] = isolated[key]
}

try {
  await registerHostDeps()
  const { Context } = await import('@deepseek-ai/cordis')
  const { default: Loader } = await import('@deepseek-ai/cordis-plugin-loader')
  const { LlmAdapter } = await import('@deepseek-ai/dsh-llm')

  for (const mode of ['native', 'ptc']) {
    const root = new Context()
    try {
      const workspace = join(fixture.root, mode)
      const sessions = join(workspace, 'sessions')
      mkdirSync(sessions, { recursive: true })
      root.provide('profileContext', { home: fixture.home, dir: fixture.home, patchPath: join(fixture.home, 'cordis.patch.yml'), installAnchor })
      const requests = new Map()
      const pending = new Map()
      const counts = []
      const approvals = []
      let approvalResult = 'allowed-once'
      root.provide('approval', { request: async ({ agent, toolName }) => { approvals.push([agent.session.header.id, toolName, approvalResult]); return approvalResult } })
      await root.plugin(Loader, { baseUrl: import.meta.url })
      const rows = [
        { id: 'llm', name: '@deepseek-ai/dsh-llm' },
        { id: 'session', name: '@deepseek-ai/dsh-session-store' },
        { id: 'session-data', name: '@deepseek-ai/dsh-session-data-persisted' },
        { id: 'session-jsonl', name: '@deepseek-ai/dsh-session-persistence-jsonl', config: { root: sessions, compression: 'zstd' } },
        { id: 'session-projection', name: '@deepseek-ai/dsh-session-projection' },
        { id: 'working-directory', name: '@deepseek-ai/dsh-working-directory', config: { defaultDirectory: workspace } },
        { id: 'agent', name: '@deepseek-ai/dsh-agent' },
        { id: 'system-prompt', name: '@deepseek-ai/dsh-system-prompt', config: { personaPrefix: '' } },
        { id: 'tools', name: '@deepseek-ai/dsh-tools' },
        { id: 'extra-plan-settings', name: new URL('../../lib/settings.js', import.meta.url).href },
        { id: 'agent-loop', name: '@deepseek-ai/dsh-agent-loop' },
      ]
      if (mode === 'ptc') rows.push(
        { id: 'subprocess', name: '@deepseek-ai/dsh-subprocess-local' },
        { id: 'sandbox-policy', name: '@deepseek-ai/dsh-sandbox-policy', config: { mode: 'workspace-write', workspaceRoot: workspace } },
        { id: 'fs-sandbox', name: '@deepseek-ai/dsh-fs-sandbox', config: { cwd: workspace } },
        { id: 'fs-observation', name: '@deepseek-ai/dsh-fs-observation-policy' },
        { id: 'sandbox', name: '@deepseek-ai/dsh-sandbox-local' },
        { id: 'ptc-runtime', name: '@deepseek-ai/dsh-ptc-runtime-node' },
        { id: 'registry', name: '@deepseek-ai/dsh-tool-registry-ptc' },
      )
      else rows.push({ id: 'registry', name: '@deepseek-ai/dsh-tool-registry-native' })
      for (const row of rows) await root.loader.create(row)
      await root.loader.await()

      class Adapter extends LlmAdapter {
        providerInfo(id) { return { id, name: provider } }
        providerRetryPolicy() { return undefined }
        async listModels(id) { return [await this.resolveModel(id, model)] }
        async resolveModel(id, name) {
          return { provider: id, id: name, name, inputModalities: ['text'], context: { contextWindow: 32768 }, defaultMaxTokens: 128, systemPromptUpdate: 'in-history' }
        }
        async prepareCall(id, name) { return { model: await this.resolveModel(id, name), stream: (options) => this.stream(options) } }
        async *stream(options) {
          const id = options.sessionId
          const seen = requests.get(id) ?? []
          seen.push({ tools: options.tools?.map((tool) => tool.name) ?? [], messages: JSON.stringify(options.messages) })
          requests.set(id, seen)
          const use = pending.get(id)
          if (use) {
            pending.delete(id)
            const { name, arguments: args } = use
            yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: id + '-' + seen.length, name, arguments: JSON.stringify(args) } }
            yield { type: 'finish', reason: { kind: 'tool-calls' } }
          } else {
            yield { type: 'block-end', index: 0, block: { type: 'text', text: 'fixture response' } }
            yield { type: 'finish', reason: { kind: 'stop' } }
          }
        }
      }
      root.llm.registerAdapter([provider], new Adapter())
      root.on('tools/pre-execute', (exec, next) => exec.definition !== undefined && exec.name === eager ? { kind: 'ask', reason: 'fixture approval' } : next())
      const register = (name, tools = root.tools) => tools.register({
        name, description: 'Controlled fixture ' + name, parameters: input,
        output: { schema: { type: 'object', additionalProperties: true }, render: () => [{ type: 'text', text: 'fixture tool executed' }] },
        async execute(_args, exec) { counts.push([exec.agent.session.header.id, name]); return { ok: true } },
      })
      register(ordinary)
      for (const [name, text] of markerSections) root.systemPrompt.section({ name, order: 700, text: () => text })

      const create = async (label, preset, parent, depth = 1) => {
        const id = mode + '-' + label
        const meta = { cwd: workspace, agentPreset: preset }
        if (parent) Object.assign(meta, { origin: 'subagent', parentSession: parent.session.header.id, delegationDepth: depth })
        return (await root.agents.create({ sessionId: id, meta, agentOptions: { provider, model } })).agent
      }
      let seq = 0
      async function drive(agent, name) {
        const id = agent.session.header.id
        if (name) pending.set(id, mode === 'native' ? { name, arguments: {} } : {
          name: 'run_code', arguments: { description: 'Controlled fixture tool call', code: 'const r = await tools[' + JSON.stringify(name) + ']({}); inspect(r);' },
        })
        const before = requests.get(id)?.length ?? 0
        agent.followup({ id: id + '-user-' + (++seq), role: 'user', content: [{ type: 'text', text: 'Controlled fixture prompt' }], source: { kind: 'user' } })
        await agent.whenIdle()
        return (requests.get(id) ?? []).slice(before)
      }
      const inboundHas = (request, name) => mode === 'native' ? request.tools.includes(name) : request.messages.includes(name)
      async function payload(agent, expected, denied = []) {
        const rows = await drive(agent)
        const [req] = rows
        const visible = req && expected.every((name) => inboundHas(req, name))
        const hidden = req && denied.every((name) => !req.tools.includes(name) && !req.messages.includes(name))
        check(rows.length === 1 && visible && hidden, agent.session.header.id + ' 实际请求', req && { names: req.tools, missing: expected.filter(n => !inboundHas(req, n)), leaked: denied.filter(n => req.tools.includes(n) || req.messages.includes(n)) })
        return req
      }

      const main = await create('main', 'extra-plan')
      const outside = await create('other-main', 'fixture-external')
      const otherChild = await create('other-child', 'fixture-external-child', outside)
      const independent = await create('custom', 'fixture-custom', main)
      const nested = await create('nested', 'fixture-nested', independent, 2)
      const peers = [independent, nested]
      const withdrawSensitive = sensitive.map((name) => register(name))
      for (const role of ROLE_IDS) peers.push(await create(role, role, main))
      const markerTexts = markerSections.map(([, text]) => text)
      for (const agent of [main, outside, otherChild]) {
        const req = await payload(agent, [ordinary, ...sensitive])
        check(markerTexts.every((text) => req?.messages.includes(text)), agent.session.header.id + ' 保留全部 MCP 提示', req?.tools)
      }
      for (const agent of peers) await payload(agent, [ordinary], [...sensitive, ...markerTexts])

      const withdraw = register(late)
      withdraw()
      const withdrawReplacement = register(late)
      for (const agent of peers) {
        await payload(agent, [ordinary], [...sensitive, late, ...markerTexts])
        check([...sensitive, late].every((name) => root.tools.registrations.get(name, agent) === undefined),
          agent.session.header.id + ' 限制后继承定义不可解析', root.tools.registrations.getAll(agent).map((def) => def.name))
      }
      check(root.tools.registrations.get(late, main) !== undefined, mode + ' 主会话读取换代定义', late)

      const child = peers.at(-1)
      await drive(child, ordinary)
      const latestToolResult = (agent) => agent.session.snapshotEvents().filter((event) => event.type === 'tool/result').at(-1)?.data
      const ordinaryWorked = counts.some(([id, name]) => id === child.session.header.id && name === ordinary)
      check(ordinaryWorked, mode + ' 子代理普通工具可执行', latestToolResult(child))
      if (!ordinaryWorked) continue
      for (const name of [eager, loader, ...resourceNames, late]) {
        const before = counts.length
        const traffic = await drive(child, name)
        const result = latestToolResult(child)
        const text = JSON.stringify(result ?? null)
        check(traffic.length >= 2 && /unknown tool|not (?:found|available|bound)|not a function|unavailable binding/i.test(text) && !/worker-exit|workspace grant/i.test(text) && counts.length === before,
          mode + ' 目标调用未执行体 ' + name, text)
      }
      const baselineCalls = counts.length
      await drive(main, eager)
      approvalResult = 'rejected'
      await drive(main, eager)
      check(counts.length === baselineCalls + 1 && counts.at(-1)?.[0] === main.session.header.id && approvals.length === 2 && approvals[0][2] === 'allowed-once' && approvals[1][2] === 'rejected', mode + ' 主会话保留审批正反对照', { counts, approvals })
      withdrawReplacement()

      // 自身注册不受 restrict；在新目标的装配处验证失败保护，不使用执行层拒绝。
      const blocked = await create('owned-negative', ROLE_IDS[0], main)
      const own = register('mcp__isolation__owned', blocked.ctx.get('tools'))
      const blockedRows = await drive(blocked)
      const stop = blocked.session.snapshotEvents().filter((event) => event.type === 'turn/end').at(-1)?.data?.reason
      check(blockedRows.length === 0 && JSON.stringify(stop).includes('子代理 MCP 装配限制未就绪'), mode + ' 收窄失效时不发模型请求', stop)
      own()
      for (const withdrawTool of withdrawSensitive) withdrawTool()
      const empty = await create('empty-after-withdraw', ROLE_IDS[0], main)
      await payload(empty, [ordinary], [...sensitive, late, ...markerTexts])
      await payload(main, [ordinary])
    } catch (error) {
      check(false, mode + ' 受控宿主专项未完成', error instanceof Error ? error.message : String(error))
      console.error(error)
    } finally {
      await root.fiber.dispose()
    }
  }
} finally {
  for (const key of envKeys) {
    if (prior[key] === undefined) delete process.env[key]
    else process.env[key] = prior[key]
  }
  try { fixture.cleanup() }
  catch (error) {
    // Windows 已加载的测试域原生模块可能仍锁住临时目录；保留独立证据，不清理其他根。
    if (process.platform !== 'win32' || error?.code !== 'EPERM') throw error
    console.error('受控夹具留存（Windows 文件仍被占用）：' + fixture.root)
  }
}

output.summary(pass, fail)
process.exitCode = fail === 0 ? 0 : 1
