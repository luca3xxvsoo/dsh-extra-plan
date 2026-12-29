// 模型选择与配置预检的宿主适配：只返回普通数据，不发起模型生成。
function selectionOf(value, omitEffort = false) {
  if (!value || typeof value.provider !== 'string' || value.provider === '' || typeof value.model !== 'string' || value.model === '') return null
  return {
    provider: value.provider,
    model: value.model,
    reasoningEffort: !omitEffort && typeof value.reasoningEffort === 'string' ? value.reasoningEffort : '',
  }
}

export function readMainModelSelection(agent) {
  try {
    const selection = selectionOf(agent?.model?.current?.())
    if (selection !== null) return selection
  } catch { /* 选择态不可读取时用请求头候补。 */ }
  try {
    const header = agent?.session?.requestHeader?.()
    return selectionOf(header?.config, header?.adapterDefaults?.reasoningEffort === true)
  } catch { return null }
}

export async function preflightResolvedModelSelection(llm, selection, signal) {
  signal?.throwIfAborted()
  if (typeof llm?.resolveCallConfig !== 'function') return 'unknown'
  try {
    const config = await llm.resolveCallConfig(selection, signal)
    signal?.throwIfAborted()
    return config?.provider === selection.provider && config?.model === selection.model
      && (selection.reasoningEffort === undefined || config.reasoningEffort === selection.reasoningEffort)
      ? 'accepted' : 'unknown'
  } catch (error) {
    signal?.throwIfAborted()
    return error?.code === 'UNSUPPORTED_REASONING_EFFORT' ? 'unsupported' : 'unknown'
  }
}
