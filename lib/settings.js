// dsh-extra-plan-settings 的唯一全局管理入口。
// settings 行 config 是全部 12 个权威值的载体；gateWords 由 preset-sync 的写回路径严格校验并保留。
// 本入口统一拥有 settings/carrier、当前值补齐；AgentPreset 仅由 preset-sync 初始/结构路径管理。
// 1 项宿主设置（toolPresentationMode）只从权威值派生到内存 definition，不再写独立公开投影行。
// 宿主访问一律经 lib/host：作用域只经 createHostPort 交成冻结 port，字段链、诊断清理状态与
// 插件挂载/引用计数分别由 lib/host/schema.js、lib/host/prune-state.js、lib/host/plugin-mount.js 模块级持有。

import { resolve as pathResolve } from 'node:path'
import { F, fieldOf, toHostSchema } from './host/schema.js'
import {
  SETTING_DEFINITIONS,
  SETTINGS_ROW_ID,
} from './preset-settings.js'
import { mountPresetSync } from './preset-sync.js'
import { absoluteRoot } from './path-policy.js'
import { settingsPathContext } from './host/paths.js'
import { createHostPort } from './host/port.js'
import { bindPresentationPolicy, disposePlugins, mountPlugin } from './host/plugin-mount.js'
import { pruneStateOf } from './host/prune-state.js'
import { SERVICES, serviceGet, appReadyOf } from './host/services.js'
import { startUsageLedgerBackground } from './usage-ledger-background.js'
import { pruneDiagnosticLogs } from './log-retention.js'

// 路径事实（profile home/patch/anchor、editorDocument 与 hostCapabilities）的唯一实现在 lib/host/paths.js；
// 设置域只按原口径传入 editor（两处调用仍传 undefined，actualEditor 语义不变），不再本地构造 profile 事实。
export const name = 'dsh-extra-plan-settings'
export const inject = []

const CLIENT_CARRIER_ENTRY_ID = 'dsh-extra-plan-client-carrier'

// Client carrier 的共享表、引用计数与幂等释放由 lib/host/plugin-mount.js 模块级持有（按宿主 loader 身份共享）；
// 本函数只负责「有没有 Loader Group」的降级告警与挂载点，释放统一委托 disposePlugins，失败仍首错重抛。
function mountClientCarrier(port) {
  const loader = port.serviceOrProperty(SERVICES.loader)
  const Group = loader !== undefined && loader !== null && loader.builtins !== undefined ? loader.builtins.group : undefined
  if (loader === undefined || loader === null || typeof Group !== 'function') {
    console.warn('[dsh-extra-plan] 宿主未提供 Loader Group，Client carrier 未挂载')
    return undefined
  }
  const handles = [mountPlugin(port, Group, [{
    id: CLIENT_CARRIER_ENTRY_ID,
    name: new URL('./client-carrier.js', import.meta.url).href,
  }])]
  return () => disposePlugins(handles)
}

/** descriptor scalarType → 宿主字段；合同负责类型/默认值，字段链（integer 的 step(1)／min(1)）由 fieldOf 承接。 */
function schemaField(definition) {
  return fieldOf(definition)
}

/** 12 项 settings 全局行 Config；volatile 字段由官方 ConfigForms 投影。 */
export const Config = toHostSchema(F.objectOf(Object.fromEntries(
  SETTING_DEFINITIONS.map((definition) => [definition.key, schemaField(definition)]),
)))

// 迁移前这里返回真 root 并在其上写符号键状态；现在只经 port.rootToken() 取不透明 token，
// 状态本体由 lib/host/prune-state.js 的模块级 WeakMap 承载，root 上不写任何属性。
function diagnosticPruneRootOf(host) {
  try {
    if (host === null || host === undefined) return null
    const token = host.rootToken()
    return token !== null && typeof token === 'object' ? token : null
  } catch (error) {
    return null
  }
}

function diagnosticPruneStateOf(host) {
  const token = diagnosticPruneRootOf(host)
  if (token === null) return null
  try {
    return pruneStateOf(token)
  } catch (error) {
    return null
  }
}

function diagnosticPruneKey(hostDataRoot) {
  const normalized = pathResolve(hostDataRoot)
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

function startupPruneDiagnosticLogsForApply(host) {
  let startupContext = null
  try { startupContext = settingsPathContext(host, undefined) } catch (error) { startupContext = null }
  const hostDataRoot = startupContext !== null && startupContext !== undefined ? startupContext.hostDataRoot : null
  if (typeof hostDataRoot !== 'string' || hostDataRoot === '') {
    console.warn('[dsh-extra-plan] diagnostic log prune skipped: no-host-root')
    return
  }
  if (host === null || host === undefined || typeof host.effect !== 'function') {
    console.warn('[dsh-extra-plan] diagnostic log prune skipped: root dispose effect unavailable')
    return
  }
  const records = diagnosticPruneStateOf(host)
  if (!(records instanceof Map)) {
    console.warn('[dsh-extra-plan] diagnostic log prune skipped: root state unavailable')
    return
  }
  let key
  try {
    key = diagnosticPruneKey(hostDataRoot)
  } catch (error) {
    console.warn('[dsh-extra-plan] diagnostic log prune skipped: invalid-host-root')
    return
  }
  try {
    host.effect(() => {
      const owner = { released: false }
      let record = records.get(key)
      let created = false
      if (record === undefined) {
        record = { owners: new Set(), status: 'scheduled', timer: null, cancelReady: null, promise: null, error: null }
        records.set(key, record)
        created = true
      }
      record.owners.add(owner)
      if (created) {
        const run = () => {
          if (records.get(key) !== record || record.status !== 'scheduled') return
          record.status = 'running'
          record.timer = null
          record.promise = Promise.resolve().then(() => pruneDiagnosticLogs(startupContext)).then((result) => {
            record.status = 'done'
            if (result !== null && typeof result === 'object' && result.status === 'pruned') {
              try { console.warn('[dsh-extra-plan] diagnostic log prune: ' + JSON.stringify(result)) } catch (error) {}
            }
          }, (error) => {
            record.error = error
            record.status = 'done'
            try { console.warn('[dsh-extra-plan] diagnostic log prune failed（不阻断启动）: ' + (error instanceof Error ? error.message : String(error))) } catch (warnError) {}
          })
        }
        const scheduleFailed = (error) => {
          record.error = error
          record.status = 'done'
          if (records.get(key) === record) records.delete(key)
          try { console.warn('[dsh-extra-plan] diagnostic log prune scheduling failed（不阻断启动）: ' + (error instanceof Error ? error.message : String(error))) } catch (warnError) {}
        }
        const schedule = () => {
          if (records.get(key) !== record || record.status !== 'scheduled' || record.timer !== null) return
          try {
            const timer = setTimeout(run, 0)
            record.timer = timer
            if (timer !== null && typeof timer === 'object' && typeof timer.unref === 'function') timer.unref()
          } catch (error) { scheduleFailed(error) }
        }
        try {
          const ready = appReadyOf(host)
          if (ready !== null) record.cancelReady = ready.onReady(schedule)
          else schedule()
        } catch (error) { scheduleFailed(error) }
      }
      return () => {
        if (owner.released) return record.promise
        owner.released = true
        record.owners.delete(owner)
        if (records.get(key) !== record) return record.promise
        if (record.status === 'scheduled' && record.owners.size === 0) {
          records.delete(key)
          if (typeof record.cancelReady === 'function') {
            try { record.cancelReady() } catch (error) {}
          }
          if (record.timer !== null) {
            try { clearTimeout(record.timer) } catch (error) {}
            record.timer = null
          }
          return undefined
        }
        if (record.status === 'running' || record.status === 'done') return record.promise
        return undefined
      }
    }, 'dsh-extra-plan-settings: diagnostic log prune')
  } catch (error) {
    try { console.warn('[dsh-extra-plan] diagnostic log prune effect failed（不阻断启动）: ' + (error instanceof Error ? error.message : String(error))) } catch (warnError) {}
  }
}

function startupArchiveForApply(host) {
  try {
    const startupContext = settingsPathContext(host, undefined)
    if (startupContext === null) {
      console.warn('[dsh-extra-plan] startup archive skipped: no-host-root')
      return
    }
    if (typeof host.effect !== 'function') {
      console.warn('[dsh-extra-plan] startup archive failed（不阻断启动）: root dispose effect unavailable')
      return
    }
    // 账本工作交由后台 controller/Worker 调度；保留 cancel/done 生命周期控制与非阻断诊断。
    const startBackground = () => {
      try {
        const handle = startUsageLedgerBackground(host, startupContext)
        let disposePromise
        const dispose = () => {
          if (disposePromise !== undefined) return disposePromise
          handle.cancel()
          disposePromise = Promise.resolve(handle.done).then(() => undefined, (error) => {
            console.warn('[dsh-extra-plan] startup archive dispose failed（不阻断卸载）: ' + (error instanceof Error ? error.message : String(error)))
          })
          return disposePromise
        }
        Promise.resolve(handle.done).then((result) => {
          if (result.status !== 'archived' && result.status !== 'up-to-date' && result.status !== 'cancelled') {
            const detail = result.status === 'failed' && typeof result.error?.message === 'string' && result.error.message !== result.reason
              ? ': ' + result.error.message.replace(/[\r\n]+/g, ' ').slice(0, 512) : ''
            console.warn('[dsh-extra-plan] startup archive ' + result.status + ': ' + (result.reason || 'unknown') + detail)
          }
        }, (error) => {
          console.warn('[dsh-extra-plan] startup archive failed（不阻断启动）: ' + (error instanceof Error ? error.message : String(error)))
        })
        return dispose
      } catch (error) {
        console.warn('[dsh-extra-plan] startup archive failed（不阻断启动）: ' + (error instanceof Error ? error.message : String(error)))
        return undefined
      }
    }
    const ready = appReadyOf(host)
    // 无有效 appReady：root effect 直接调度后台 controller/Worker，不在主线程同步扫描。
    if (ready === null) {
      host.effect(startBackground, 'dsh-extra-plan-settings: usage ledger background')
      return
    }
    // 有 appReady：把账本扫描推迟到启动完成后的下一个宏任务，启动关键路径不再等扫描。
    host.effect(() => {
      let closed = false
      let pending = null
      let dispose
      const cancelReady = ready.onReady(() => {
        pending = setImmediate(() => {
          pending = null
          if (closed) return
          try {
            dispose = startBackground()
          } catch (error) {
            console.warn('[dsh-extra-plan] startup archive failed（不阻断启动）: ' + (error instanceof Error ? error.message : String(error)))
          }
        })
      })
      return () => {
        closed = true
        if (typeof cancelReady === 'function') cancelReady()
        if (pending !== null) { clearImmediate(pending); pending = null }
        return typeof dispose === 'function' ? dispose() : undefined
      }
    }, 'dsh-extra-plan-settings: usage ledger background')
  } catch (error) {
    console.warn('[dsh-extra-plan] startup archive failed（不阻断启动）: ' + (error instanceof Error ? error.message : String(error)))
  }
}

export function apply(ctx) {
  const host = createHostPort(ctx)
  startupPruneDiagnosticLogsForApply(host)
  startupArchiveForApply(host)
  // 三处宿主服务注入：作用域一律取自 port.withScoped 交出的项目自有 scope，效果仍登记在 apply 的同一作用域上。
  host.withScoped([SERVICES.loader], (scope) => scope.effect(() => mountClientCarrier(scope), 'dsh-extra-plan-settings: internal client carrier'))
  host.withScoped([SERVICES.settings], (scope) => scope.effect(() => {
    // 迁移前是按成员读取注入子作用域上的 settings 服务；child 形状既可能有 get 也可能只有成员，故走 serviceOrProperty。
    const settingsService = scope.serviceOrProperty(SERVICES.settings)
    // 宿主未提供 settings 服务时不注册策略（迁移前该 inject 回调本就不会触发，不制造新抛错）。
    if (settingsService === undefined || settingsService === null) {
      console.warn('[dsh-extra-plan] settings policy skipped: settings service unavailable')
      return undefined
    }
    // 展示策略的第二个参数（迁移前取自 apply 作用域的宿主句柄）由 bindPresentationPolicy 在 lib/host 内绑定。
    return bindPresentationPolicy(settingsService, host, { auto: false })
  }, 'dsh-extra-plan-settings: settings policy'))
  host.withScoped([SERVICES.configEditor, SERVICES.profileContext], (scope) => scope.effect(
    () => mountPresetSync(scope, { installAnchor: absoluteRoot(serviceGet(host, SERVICES.profileContext)?.installAnchor) }),
    'dsh-extra-plan-settings: sync and adapter lifecycle',
  ))
}

export { SETTINGS_ROW_ID }
