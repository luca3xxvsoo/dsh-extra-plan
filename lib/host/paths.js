// dsh-extra-plan 宿主路径事实适配器：profile 事实与 hostCapabilities 的唯一实现。
// 合并自（HEAD 版本，逐行对照）：
//   index.js:273 profileFactsOf、index.js:341 pathContextFor
//   lib/settings.js:56 settingsPathContext（含 actualEditor 补充，见 profileFacts 的 editorGate 参数）
// 判定顺序、状态取值（missing/invalid/conflict/valid）、capability 描述与降级语义逐项保持迁移前口径；
// 下游只消费本文件输出，不再各自构造 profile 事实。
// 边界（B2-2）：服务读取一律经 ./services.js；不 import index.js（避免循环依赖）；
// 入参只有 ctx 与 cwd 这类普通对象；不写盘；不 spawn；不做业务判定（拒绝文案等留在调用方）。

import { dirname, resolve as pathResolve } from 'node:path'
import { createPathContext } from '../path-policy.js'
import { SERVICES, serviceGet, configEditorOf, dshHomeProviderOf } from './services.js'

// 迁移前绝对根规范化（index.js:240-247、lib/settings.js:23-30 同文）：
// 非字符串／空白 → null；其余交给 createPathContext 的 workspaceRoot 规范化，异常折叠为 null。
export function absoluteRoot(value) {
  if (typeof value !== 'string' || value.trim() === '') return null
  try {
    return createPathContext({ workspaceRoot: value }).workspaceRoot
  } catch {
    return null
  }
}

// 迁移前目录根事实（index.js:249-253、lib/settings.js:32-36 同文）：present 非 true 即 missing。
export function rootFact(value, present) {
  if (present !== true) return { state: 'missing', path: null }
  const normalized = absoluteRoot(value)
  return normalized === null ? { state: 'invalid', path: null } : { state: 'valid', path: normalized }
}

// 迁移前文档事实（index.js:267-271、lib/settings.js:45-49 同文）：除 present 外，空值同样归 missing。
export function documentFact(value, present) {
  if (present !== true || value === undefined || value === null || value === '') return { state: 'missing', path: null }
  const normalized = absoluteRoot(value)
  return normalized === null ? { state: 'invalid', path: null } : { state: 'valid', path: normalized }
}

// 迁移前根比较（index.js:255-260、lib/settings.js:38-43 同文）：任一侧为 null 即不等；
// win32 下大小写不敏感；两侧先 pathResolve 再比较。
export function sameRoot(left, right) {
  if (left === null || right === null) return false
  const a = pathResolve(left)
  const b = pathResolve(right)
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

// 迁移前授权根重叠判定（index.js:331-339）：双向包含、大小写不敏感；分隔符按任一侧是否含反斜杠选择。
export function pathRootsOverlap(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false
  if (left === '' || right === '') return false
  const sep = left.includes('\\') || right.includes('\\') ? '\\' : '/'
  const a = left.replace(/[\\/]+$/, '').toLowerCase()
  const b = right.replace(/[\\/]+$/, '').toLowerCase()
  if (a === '' || b === '') return false
  return a === b || a.startsWith(b + sep) || b.startsWith(a + sep)
}

// profile 事实（唯一实现）。options：
//   editorGate + editor：迁移前 lib/settings.js:62-67 的 actualEditor 补充，以可复用参数承载——
//     editorGate === true 时，只有解析出的 configEditor 句柄与 options.editor 是同一对象才做
//     editor.documentPath 判定；否则按迁移前 index.js:279-283 口径，直接用解析出的句柄判定。
//     （注意：settings.js 迁移前两处调用都传 editor = undefined ⇒ actualEditor 恒 false ⇒
//      editorDocument 事实恒为 missing；本函数逐字保留该口径，传 editorGate: true + undefined 可复现。）
// 返回字段与迁移前 profileFactsOf 完全一致（hostDataRoot/hostState/profilePatch/documentState/
// documentPath/documentCapability/installAnchor），不多不少。
export function profileFacts(ctx, options = {}) {
  const profile = serviceGet(ctx, SERVICES.profileContext)
  const has = (key) => profile !== undefined && profile !== null && Object.prototype.hasOwnProperty.call(profile, key)
  const profileHomeFact = rootFact(profile?.home, has('home'))
  const profilePatchFact = rootFact(profile?.patchPath, has('patchPath'))
  const installAnchorFact = rootFact(profile?.installAnchor, has('installAnchor'))
  const editorService = configEditorOf(ctx)
  const editorGate = options.editorGate === true
  const editor = editorGate ? (editorService !== null && editorService === options.editor ? editorService : null) : editorService
  let editorDocumentFact = { state: 'missing', path: null }
  if (editor !== null) {
    try { editorDocumentFact = documentFact(editor.documentPath, editor.documentPath !== undefined) } catch (error) { editorDocumentFact = { state: 'invalid', path: null } }
  }
  // 判定优先级（迁移前 index.js:284-297、lib/settings.js:68-81 同序）：invalid > conflict > editorDocument > profilePatch > missing。
  let documentState = 'missing'
  let documentPath = null
  let documentCapability = null
  if (profilePatchFact.state === 'invalid' || editorDocumentFact.state === 'invalid') documentState = 'invalid'
  else if (profilePatchFact.state === 'valid' && editorDocumentFact.state === 'valid' && !sameRoot(profilePatchFact.path, editorDocumentFact.path)) documentState = 'conflict'
  else if (editorDocumentFact.state === 'valid') {
    documentState = 'valid'
    documentPath = editorDocumentFact.path
    documentCapability = profilePatchFact.state === 'valid' ? 'profilePatch' : 'editorDocument'
  } else if (profilePatchFact.state === 'valid') {
    documentState = 'valid'
    documentPath = profilePatchFact.path
    documentCapability = 'profilePatch'
  }
  const homeProvider = dshHomeProviderOf(ctx)
  let dshHomeFact = { state: 'missing', path: null }
  if (homeProvider !== null) {
    try { dshHomeFact = rootFact(homeProvider(), true) } catch (error) { dshHomeFact = { state: 'invalid', path: null } }
  }
  const envPresent = Object.prototype.hasOwnProperty.call(process.env, 'DSH_HOME')
  const envHomeFact = rootFact(process.env.DSH_HOME, envPresent)
  const trustedSources = [profileHomeFact, dshHomeFact]
  const invalidTrustedSource = trustedSources.some((item) => item.state === 'invalid')
  const validSources = trustedSources.filter((item) => item.state === 'valid')
  const trustedConflict = validSources.some((item) => !sameRoot(item.path, validSources[0]?.path))
  const envConflict = validSources.length > 0 && envHomeFact.state === 'valid' && !sameRoot(envHomeFact.path, validSources[0]?.path)
  const envInvalidWithTrustedRoot = validSources.length > 0 && envHomeFact.state === 'invalid'
  const hostConflict = trustedConflict || envConflict
  // hostState 四态（迁移前 index.js:306-313、lib/settings.js:90-97 同式）：
  // invalid（可信源非法／环境非法但存在可信根）> conflict（可信源互相矛盾／环境与可信根矛盾）>
  // missing（无有效可信源）> valid。hostDataRoot 仅在 valid 时取第一个有效可信源。
  const hostState = invalidTrustedSource || envInvalidWithTrustedRoot ? 'invalid' : hostConflict ? 'conflict' : validSources.length === 0 ? 'missing' : 'valid'
  const hostDataRoot = hostState === 'valid' ? validSources[0].path : null
  return {
    hostDataRoot,
    hostState,
    profilePatch: profilePatchFact.state === 'valid' ? profilePatchFact.path : null,
    documentState,
    documentPath,
    documentCapability,
    installAnchor: installAnchorFact.state === 'valid' ? installAnchorFact.path : null,
  }
}

// hostCapabilities 构造（唯一实现）。迁移前两处口径的差异只由 options 表达，不各自再写一遍：
//   includeInstallRoot === true：追加 installRoot（probe-reference），并按迁移前 index.js:348-356
//     的重叠跳过规则判定（与 workspaceRoot、hostDataRoot 任一方向重叠即不注册；hostDataRoot 只在
//     hostState === 'valid' 时参与判定）。
//   options.workspaceRoot：installRoot 重叠判定用的工作区根（未提供即 null）。
export function hostCapabilitiesOf(facts, options = {}) {
  const workspaceRoot = options.workspaceRoot === undefined ? null : options.workspaceRoot
  const capabilities = {}
  if (facts.profilePatch !== null) capabilities.profilePatch = { path: facts.profilePatch, type: 'file', access: 'write', purpose: 'config-editor' }
  if (facts.documentCapability === 'editorDocument' && facts.documentPath !== null) capabilities.editorDocument = { path: facts.documentPath, type: 'file', access: 'read', purpose: 'config-editor' }
  if (facts.installAnchor !== null) capabilities.installAnchor = { path: facts.installAnchor, type: 'file', access: 'read', purpose: 'install-anchor' }
  if (options.includeInstallRoot === true && facts.installAnchor !== null) {
    const installRootPath = dirname(facts.installAnchor)
    const hostDataRootPath = facts.hostState === 'valid' && facts.hostDataRoot !== null ? facts.hostDataRoot : null
    if (!pathRootsOverlap(installRootPath, workspaceRoot) && !pathRootsOverlap(installRootPath, hostDataRootPath)) {
      capabilities.installRoot = { path: installRootPath, type: 'directory', access: 'read', purpose: 'probe-reference' }
    }
  }
  return capabilities
}

// 路径上下文（index.js:341-362 口径，唯一实现）：workspaceRoot 取 cwd 的绝对根；
// 三项基础能力 + installRoot；三者全空返回 null；createPathContext 抛错折叠为 null。
export function pathContextFor(ctx, cwd) {
  const facts = profileFacts(ctx)
  const workspaceRoot = absoluteRoot(cwd)
  const capabilities = hostCapabilitiesOf(facts, { workspaceRoot, includeInstallRoot: true })
  const options = { hostCapabilities: capabilities }
  if (workspaceRoot !== null) options.workspaceRoot = workspaceRoot
  if (facts.hostState === 'valid' && facts.hostDataRoot !== null) options.hostDataRoot = facts.hostDataRoot
  if (options.workspaceRoot === undefined && options.hostDataRoot === undefined && Object.keys(capabilities).length === 0) return null
  try { return createPathContext(options) } catch (error) { return null }
}

// 路径上下文（lib/settings.js:56-108 口径，唯一实现）：不注册 workspaceRoot 与 installRoot；
// editor 第 2 参与迁移前同义（undefined ⇒ 不启用 editorDocument 判定，见 profileFacts 的 editorGate）；
// 空值判定只看 hostDataRoot 与 capabilities。
export function settingsPathContext(ctx, editor) {
  const facts = profileFacts(ctx, { editorGate: true, editor })
  const capabilities = hostCapabilitiesOf(facts, { workspaceRoot: null, includeInstallRoot: false })
  const options = { hostCapabilities: capabilities }
  if (facts.hostState === 'valid' && facts.hostDataRoot !== null) options.hostDataRoot = facts.hostDataRoot
  if (options.hostDataRoot === undefined && Object.keys(capabilities).length === 0) return null
  try { return createPathContext(options) } catch (error) { return null }
}

// 迁移前 index.js:325-327 的同名单点取值：只保留 installAnchor 一个事实。
export function installAnchorOf(ctx) {
  return profileFacts(ctx).installAnchor
}
