// 装配投影适配器：读取 PromptAssembly 形状，以及安装锚点上的宿主 SDK 渲染入口和沙箱 schema 字段。
// 边界：不写盘、不 spawn、不做投影判定——
// 「哪些工具该裁、哪段该替换、catalog 要不要隐藏」全部留在 lib/assembly-presentation.js；
// 本模块只提供事实读取、契约化投影输入（sections／contexts／tools 列表与 variables 映射）、
// 原样回填与能力探测。
// 工具面（definitions／schemas）一律经 lib/host/tools.js 适配器取用，方法名不在本文件出现。
// 宿主 SDK 渲染入口的解析链：
// 解析路径（installAnchor 断言 → createRequire(anchor).resolve 单候选 → 动态 import 按锚点缓存 →
// 按 language 取宿主模块的 renderToolsSdk，0.3.0 宿主 PTC 只有 typescript）与失败语义（带 cause 抛错、失败不缓存）。
//
// 降级值总表：
//   assemblyPresentationInputOf → null（assembly 不是对象；调用方原样返回该输入）
//   withPresentationParts       → 新对象，只替换 sections／tools，其余字段与引用原样保留
//   toolRegistryOf              → undefined（作用域缺失／无 get／get 抛错／服务非对象）
//   toolSchemaSourceOf          → undefined（工具服务缺失、两个来源都取用失败）
//   dshToolsEntryPath           → 抛错（带 cause，文案见函数内）
//   loadSdkRendererModule       → Promise（导入失败带 cause 抛错，且不留下失败缓存）
//   sdkRenderFunctionOf         → 抛错（语言不支持：extra-plan: unsupported SDK renderer language <language>）
//   escalationSchemaFieldsOf    → 官方升级字段形状；解析失败返回 undefined，由呈现层原样保留 schema。

import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { toolDefinitions, toolSchemas, toolsServiceOf } from './tools.js'

// 装配形状字段清单（唯一真源）：sections／contexts／tools 为数组，variables 为映射。
export const ASSEMBLY_SHAPE_FIELDS = Object.freeze(['sections', 'contexts', 'tools', 'variables'])

// 契约化投影输入：宿主嵌套形状只在此处解引用，下游只见平坦 DTO。
// 字段缺失或类型不符一律折成 null（= 宿主未提供；原值回填由 withPresentationParts 负责）。
export function assemblyPresentationInputOf(assembly) {
  if (assembly === null || typeof assembly !== 'object') return null
  return {
    sections: Array.isArray(assembly.sections) ? assembly.sections : null,
    contexts: Array.isArray(assembly.contexts) ? assembly.contexts : null,
    tools: Array.isArray(assembly.tools) ? assembly.tools : null,
    variables: assembly.variables !== null && typeof assembly.variables === 'object' && !Array.isArray(assembly.variables) ? assembly.variables : null,
  }
}

// 原样回填：parts.sections／parts.tools 为 null 表示「宿主原值不变」；只替换这两项，
// 其余字段（contexts／variables 与非数组形态的原始值）保持原引用，产出与 {...assembly, sections, tools} 等价。
export function withPresentationParts(assembly, parts) {
  const sections = parts !== null && typeof parts === 'object' && parts.sections !== null && parts.sections !== undefined ? parts.sections : null
  const tools = parts !== null && typeof parts === 'object' && parts.tools !== null && parts.tools !== undefined ? parts.tools : null
  return {
    ...assembly,
    sections: sections === null ? assembly.sections : sections,
    tools: tools === null ? assembly.tools : tools,
  }
}

// 工具服务解析（toolRegistryOf）：作用域缺失／无 get／get 抛错 → undefined；
// 取到的服务不是对象（含函数型服务）同样折叠为 undefined。服务读取经 lib/host/tools.js 的 toolsServiceOf。
export function toolRegistryOf(agent) {
  if (agent === undefined || agent === null) return undefined
  const agentCtx = agent.ctx
  if (agentCtx === undefined || agentCtx === null || typeof agentCtx.get !== 'function') return undefined
  const tools = toolsServiceOf(agentCtx)
  return tools !== null && typeof tools === 'object' ? tools : undefined
}

// 工具契约来源：definitions 优先、schemas 回落。
// 返回 { source: 'definitions' | 'schemas', items }；items 为宿主数组原样（不拷贝、不裁剪、不排序）。
// 裁剪与渲染口径留在 lib/assembly-presentation.js。
export function toolSchemaSourceOf(agent) {
  if (toolRegistryOf(agent) === undefined) return undefined
  const definitions = toolDefinitions(agent)
  if (definitions !== undefined) return { source: 'definitions', items: definitions }
  const schemas = toolSchemas(agent)
  if (schemas === undefined) return undefined
  return { source: 'schemas', items: schemas }
}

function errorWithCause(message, cause) {
  const error = new Error(message)
  error.cause = cause
  return error
}

function assertInstallAnchor(installAnchor) {
  if (typeof installAnchor !== 'string' || installAnchor.trim() === '' || !isAbsolute(installAnchor) || installAnchor.split(/[\\/]/).pop() !== 'package.json') {
    throw new Error('extra-plan: installAnchor 必须是绝对 dsh 应用 package.json 文件')
  }
  if (!existsSync(installAnchor)) throw new Error('extra-plan: installAnchor 不存在：' + installAnchor)
  let manifest
  try {
    manifest = JSON.parse(readFileSync(installAnchor, 'utf8'))
  } catch (cause) {
    throw errorWithCause('extra-plan: installAnchor manifest 无法读取：' + installAnchor, cause)
  }
  if (manifest === null || typeof manifest !== 'object' || manifest.name !== '@deepseek-ai/dsh') {
    throw new Error('extra-plan: installAnchor 不是 @deepseek-ai/dsh 应用 package.json：' + installAnchor)
  }
  return installAnchor
}

// 只读取官方 schema 字段，按安装锚点缓存，不回落项目目录或全局。
const escalationFieldsByAnchor = new Map()

export function escalationSchemaFieldsOf(installAnchor) {
  if (typeof installAnchor !== 'string' || installAnchor.trim() === '') return undefined
  if (escalationFieldsByAnchor.has(installAnchor)) return escalationFieldsByAnchor.get(installAnchor)
  let fields
  try {
    const sandboxModule = createRequire(assertInstallAnchor(installAnchor))('@deepseek-ai/dsh-sandbox')
    const candidate = sandboxModule?.ESCALATION_SCHEMA_FIELDS
    if (candidate !== null && typeof candidate === 'object' && Object.keys(candidate).length > 0) fields = candidate
  } catch (error) {
    fields = undefined
  }
  escalationFieldsByAnchor.set(installAnchor, fields)
  return fields
}

// 单候选语义：目标包（dsh-tool-registry-ptc）只有一个入口，解析成功即返回该入口路径（不再是数组）。
export function dshToolsEntryPath(installAnchor) {
  const anchor = assertInstallAnchor(installAnchor)
  try {
    return createRequire(anchor).resolve('@deepseek-ai/dsh-tool-registry-ptc')
  } catch (cause) {
    throw errorWithCause('extra-plan: 无法从 installAnchor 解析 @deepseek-ai/dsh-tool-registry-ptc：' + anchor, cause)
  }
}

const sdkRendererModulePromises = new Map()
export function loadSdkRendererModule(installAnchor) {
  const cached = sdkRendererModulePromises.get(installAnchor)
  if (cached !== undefined) {
    assertInstallAnchor(installAnchor)
    return cached
  }
  // 入口解析在 async 包装外同步抛：调用方须经 async 函数（如 resolveToolsSdkRenderer）承接，否则会变成同步异常。
  const entry = dshToolsEntryPath(installAnchor)
  const pending = (async () => {
    try {
      return await import(pathToFileURL(entry).href)
    } catch (cause) {
      throw errorWithCause('extra-plan: dsh-tool-registry-ptc SDK renderer 不可用（installAnchor=' + installAnchor + '）', cause)
    }
  })()
  sdkRendererModulePromises.set(installAnchor, pending)
  pending.catch(() => {
    if (sdkRendererModulePromises.get(installAnchor) === pending) sdkRendererModulePromises.delete(installAnchor)
  })
  return pending
}

// 返回当前语言对应的宿主 renderer 函数引用；模块 promise 按 installAnchor 隔离缓存。
// 0.3.0 宿主 PTC 只有 typescript：内核语言闸只收 typescript，且模块只导出 renderToolsSdk，
// 故非 typescript（含 python）一律取不到 renderer，走下方同一抛错分支（不做任何回落候选）。
// 语言不支持时抛 extra-plan: unsupported SDK renderer language <language>（文案被验收依赖，不可改）。
export async function sdkRenderFunctionOf(language, installAnchor) {
  const rendererModule = await loadSdkRendererModule(installAnchor)
  const render = language === 'typescript' ? rendererModule.renderToolsSdk : undefined
  if (typeof render !== 'function') throw new Error('extra-plan: unsupported SDK renderer language ' + language)
  return render
}
