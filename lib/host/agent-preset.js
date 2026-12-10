// 官方 AgentPreset adapter 动态加载的唯一出口：createRequire 与 @deepseek-ai/dsh-agent-preset 的加载只在本文件。
// 交出的是项目自有描述对象（id 固定 + adapter 原文），宿主模块对象不作模块本体外露；同一 installAnchor 只加载一次。
// installAnchor 校验与错误文案、errorWithCause 原因链逐字承接迁移前实现，不弱化任何一句。
// 导出：loadAgentPresetAdapter。

import { existsSync, readFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { createRequire } from 'node:module'

const ADAPTER_ID = 'official-agent-preset'
const PACKAGE_NAME = '@deepseek-ai/dsh-agent-preset'
const adapterByAnchor = new Map()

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

export function loadAgentPresetAdapter(installAnchor) {
  const cached = adapterByAnchor.get(installAnchor)
  if (cached !== undefined) return cached
  try {
    const anchor = assertInstallAnchor(installAnchor)
    const officialRequire = createRequire(anchor)
    const loaded = officialRequire(PACKAGE_NAME)
    const adapter = loaded !== null && typeof loaded === 'object' && loaded.default !== undefined ? loaded.default : loaded
    if (adapter === null || adapter === undefined) throw new Error('@deepseek-ai/dsh-agent-preset 导出为空')
    const descriptor = Object.freeze({ id: ADAPTER_ID, adapter })
    adapterByAnchor.set(anchor, descriptor)
    return descriptor
  } catch (cause) {
    throw errorWithCause('extra-plan: @deepseek-ai/dsh-agent-preset 官方 adapter 不可用（installAnchor=' + String(installAnchor) + '）', cause)
  }
}
