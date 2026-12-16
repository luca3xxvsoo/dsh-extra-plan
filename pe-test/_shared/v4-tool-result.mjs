// _shared/v4-tool-result.mjs — v4 会话 tool/result 纯解析
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function isToolResultType(value) {
  return value === 'tool/result' || (Array.isArray(value) && value.includes('tool/result'))
}

export function toolResultOf(event) {
  if (!isObject(event) || !isToolResultType(event.type) || !isObject(event.data)) return null
  const message = event.data.message
  const source = isObject(message) ? message.source : null
  if (
    !isObject(message) ||
    typeof message.id !== 'string' || message.id === '' ||
    message.role !== 'tool' ||
    !isObject(source) || source.kind !== 'tool' || typeof source.callId !== 'string' || source.callId === '' ||
    typeof message.toolCallId !== 'string' || message.toolCallId === '' || source.callId !== message.toolCallId ||
    !Array.isArray(message.content)
  ) return null
  const text = message.content.map((block) => isObject(block) && block.type === 'text' && typeof block.text === 'string' ? block.text : '').join('')
  return { callId: message.toolCallId, isError: message.isError === true, text }
}
