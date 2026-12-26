// save_plan 渲染模块：把 normalizeSpec 输出模型渲染为解析器认识的两份 Markdown。
// 纯函数：不读盘、对 normalize 输出不抛错（total）；同一模型两次渲染字节级一致。
// 行序按 lib/save-plan-markdown-parser.js FIELD_DEFINITIONS 的字段与块序；方案文件内字段序=
// 文件操作→(仅 modify 的源编码)→修改点→修改位置→定位锚点→(生成来源/生成命令/生成产物)→修改。
// 字段值单行化是第一道防线：任何值内换行/回车压成单个空格并 trim，产物每行必然是「- 字段：值」；
// 解析层续行诊断是第二道防线。
import { OPERATION_LABELS } from './save-plan-spec.js'

function textOf(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[\r\n]+/g, ' ').trim()
}

function listOf(value) {
  return Array.isArray(value) ? value : []
}

// normalize 输出里的对象条目；对非对象条目直接跳过，保证渲染器对任何输入都不抛错。
function objectList(value) {
  return listOf(value).filter((item) => item !== null && typeof item === 'object')
}

// 备份文件块：只读模型里的 backup（目录由调用方补时间戳后给出），无备份需求时原样返回 lines。
function renderBackupBlock(lines, backup) {
  if (backup === null || typeof backup !== 'object') return lines
  const dir = textOf(backup.dir)
  const files = listOf(backup.files)
  if (dir === '' || files.length === 0) return lines
  lines.push('[备份文件]')
  lines.push('- 备份目录：' + dir)
  for (const file of files) lines.push('- 备份文件：' + textOf(file))
  return lines
}

function fileLabel(role) {
  if (role === 'main') return '主文件'
  if (role === 'related') return '关联文件'
  return '收尾文件'
}

function operationLabel(operation) {
  return OPERATION_LABELS[operation] === undefined ? '' : OPERATION_LABELS[operation]
}

// 依赖列表：全部任务 id 升序，渲染为 [任务a]、[任务b]；空则「无」。
function taskRefList(ids) {
  const out = []
  const sorted = listOf(ids).map((id) => Number(id)).sort((left, right) => left - right)
  for (const id of sorted) out.push('[任务' + id + ']')
  return out.length === 0 ? '无' : out.join('、')
}

// 正式验收：normalize 已按 id→序号表解析成 [检查N]，这里只拼接。
function acceptanceLabels(value) {
  if (Array.isArray(value)) return value
  if (value !== null && typeof value === 'object' && Array.isArray(value.labels)) return value.labels
  return []
}

function checkRefList(labels) {
  const out = []
  for (const label of listOf(labels)) out.push(String(label))
  return out.join('、')
}

function acceptanceOf(point) {
  return point !== null && point !== undefined && typeof point.acceptance === 'object' && point.acceptance !== null ? point.acceptance : {}
}

// 方案侧文件块：主文件/关联文件/收尾文件 + 文件操作 + 每点修改点/定位字段/动作。
// 收尾文件的动作字段是「收尾动作」（解析器 closure 块只接受 closureActions，不接受 修改）。
function renderPlanFileBlocks(lines, files, actionLabel) {
  const actions = actionLabel === '收尾动作' ? '收尾动作' : '修改'
  for (const file of objectList(files)) {
    lines.push('- ' + fileLabel(file.role) + '：' + textOf(file.path))
    lines.push('- 文件操作：' + operationLabel(file.operation))
    if (file.operation === 'modify') lines.push('- 源编码：' + textOf(file.encoding))
    for (const point of objectList(file.points)) {
      lines.push('- 修改点：' + textOf(point.id))
      if (file.operation === 'modify') {
        lines.push('- 修改位置：' + textOf(point.location))
        lines.push('- 定位锚点：' + textOf(point.anchor))
      }
      if (file.operation === 'generate') {
        for (const source of listOf(point.generationSources)) lines.push('- 生成来源：' + textOf(source))
        lines.push('- 生成命令：' + textOf(point.generationCommand))
        for (const output of listOf(point.generationOutputs)) lines.push('- 生成产物：' + textOf(output))
      }
      lines.push('- ' + actions + '：' + textOf(point.action))
    }
  }
}

// 验收侧文件块：主文件/关联文件/收尾文件 + 文件操作 + 每点对应修改点/验收定位/期望。
function renderChecklistFileBlocks(lines, files) {
  for (const file of objectList(files)) {
    lines.push('- ' + fileLabel(file.role) + '：' + textOf(file.path))
    lines.push('- 文件操作：' + operationLabel(file.operation))
    for (const point of objectList(file.points)) {
      lines.push('- 对应修改点：' + textOf(point.id))
      const acceptance = acceptanceOf(point)
      lines.push('- 验收定位：' + textOf(acceptance.location))
      for (const expectation of listOf(acceptance.expectations)) lines.push('- 期望：' + textOf(expectation))
    }
  }
}

export function renderPlanMarkdown(model) {
  const source = model !== null && typeof model === 'object' ? model : {}
  const lines = []
  lines.push('- 派遣说明：' + textOf(source.dispatchNote))
  renderBackupBlock(lines, source.backup)
  for (const task of objectList(source.tasks)) {
    lines.push('')
    lines.push('[任务' + textOf(task.id) + '] ' + textOf(task.title))
    renderPlanFileBlocks(lines, task.files, '修改')
    lines.push('- 执行组：' + textOf(task.group))
    lines.push('- 依赖：' + taskRefList(task.dependsOn))
    lines.push('- 依赖理由：' + (listOf(task.dependsOn).length === 0 ? '无' : textOf(task.dependencyReason)))
    lines.push('- 分组理由：' + (textOf(task.groupReason) === '' ? '无' : textOf(task.groupReason)))
    for (const selfCheck of listOf(task.selfChecks)) lines.push('- 自检：' + textOf(selfCheck))
    if (textOf(task.resources) !== '') lines.push('- 独占资源：' + textOf(task.resources))
  }
  const closure = source.closure
  if (closure !== null && closure !== undefined) {
    lines.push('')
    lines.push('[收尾]')
    for (const action of listOf(closure.actions)) lines.push('- 收尾动作：' + textOf(action))
    renderPlanFileBlocks(lines, closure.files, '收尾动作')
    lines.push('- 收尾依赖：' + taskRefList(listOf(source.tasks).map((task) => task.id)))
    for (const selfCheck of listOf(closure.selfChecks)) lines.push('- 自检：' + textOf(selfCheck))
    if (textOf(closure.resources) !== '') lines.push('- 独占资源：' + textOf(closure.resources))
  }
  return lines.join('\n') + '\n'
}

export function renderChecklistMarkdown(model) {
  const source = model !== null && typeof model === 'object' ? model : {}
  const lines = []
  lines.push('- 验收说明：' + textOf(source.reviewNote))
  renderBackupBlock(lines, source.backup)
  for (const task of objectList(source.tasks)) {
    lines.push('')
    lines.push('[任务' + textOf(task.id) + '] ' + textOf(task.title))
    // 整体期望先于文件块，避免被解析成最后一个修改点的期望。
    for (const expectation of listOf(task.expectations)) lines.push('- 期望：' + textOf(expectation))
    renderChecklistFileBlocks(lines, task.files)
    for (const prohibition of listOf(task.prohibitions)) lines.push('- 禁止：' + textOf(prohibition))
    lines.push('- 正式验收：' + checkRefList(acceptanceLabels(task.formalAcceptance)))
  }
  const closure = source.closure
  if (closure !== null && closure !== undefined) {
    lines.push('')
    lines.push('[收尾]')
    for (const expectation of listOf(closure.expectations)) lines.push('- 期望：' + textOf(expectation))
    renderChecklistFileBlocks(lines, closure.files)
    for (const prohibition of listOf(closure.prohibitions)) lines.push('- 禁止：' + textOf(prohibition))
    lines.push('- 正式验收：' + checkRefList(acceptanceLabels(closure.formalAcceptance)))
  }
  for (const check of objectList(source.checks)) {
    lines.push('')
    lines.push('[检查' + textOf(check.id) + '] ' + textOf(check.title))
    lines.push('- 验收组：' + textOf(check.reviewGroup))
    lines.push('- 取证方式：' + textOf(check.evidenceMode))
    lines.push('- 工作目录：' + textOf(check.workdir))
    for (const action of listOf(check.checks)) lines.push('- 检查：' + textOf(action))
    for (const evidence of listOf(check.evidence)) lines.push('- 验收证据：' + textOf(evidence))
    if (textOf(check.resources) !== '') lines.push('- 独占资源：' + textOf(check.resources))
  }
  const globalAcceptance = source.globalAcceptance
  if (globalAcceptance !== null && globalAcceptance !== undefined) {
    lines.push('')
    lines.push('[全局验收]')
    for (const expectation of listOf(globalAcceptance.expectations)) lines.push('- 期望：' + textOf(expectation))
    for (const prohibition of listOf(globalAcceptance.prohibitions)) lines.push('- 禁止：' + textOf(prohibition))
    lines.push('- 正式验收：' + checkRefList(acceptanceLabels(globalAcceptance.formalAcceptance)))
  }
  return lines.join('\n') + '\n'
}
