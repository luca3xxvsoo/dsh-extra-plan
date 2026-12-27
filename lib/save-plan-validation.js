import { SAVE_PLAN_LIMITS, formatSavePlanSummary } from './save-contract.js'
import { parseTaskDocument } from './save-plan-markdown-parser.js'
import { makeDiagnostic, diagnosticContext } from './save-plan-validation-diagnostics.js'
import {
  DUPLICATE_CHECK_MESSAGE,
  EMPTY_FILE_MARKER,
  FILE_OPERATION_RE,
  GROUP_RE,
  MODIFICATION_POINT_RE,
  REVIEW_GROUP_RE,
  canonicalEncodingOf,
  isAcceptancePlaceholder,
  isPlaceholderAnchor,
  parseCheckRefs,
  parseDependencies,
  parseLocation,
  parseResources,
  pathIssue,
  pathKey,
  pointIdentity,
  referencePathIssue,
  workdirIssue,
  workdirKey,
} from './save-plan-shared-checks.js'
import { bindSummaryBuilder, buildSummaryFromModel, isModelSpec } from './save-plan-model-summary.js'

const CONTRACT_ERROR_PREFIX = 'save_plan: 文件级任务合同校验不通过'
const MAX_DIAGNOSTICS = 40

function validateIds(items, document, diagnostics, kind) {
  const subject = (item, lineKind) => ({ kind: kind === '检查' ? 'check' : 'task', id: item.id, lineKind })
  const seen = new Map()
  for (const item of items) {
    if (seen.has(item.id)) diagnostics.push(makeDiagnostic(document, item.id, kind + 'ID', item.id, kind + ' ID 不得重复', undefined, item.line, subject(item, 'actual')))
    else seen.set(item.id, item)
  }
  const ids = Array.from(seen.keys()).sort((a, b) => a - b)
  const continuous = ids.length > 0 && ids.every((id, index) => id === index + 1)
  const ordered = items.every((item, index) => item.id === index + 1)
  if (ids.length > 0 && !continuous) diagnostics.push(makeDiagnostic(document, ids[0], kind + 'ID', ids.join('、'), kind + ' ID 必须从 1 连续递增且不重复', undefined, seen.get(ids[0]).line, subject(seen.get(ids[0]), 'reference')))
  if (ids.length > 0 && continuous && !ordered) diagnostics.push(makeDiagnostic(document, items[0].id, kind + 'ID', items.map((item) => item.id).join('、'), kind + '块必须按 ID 从 1 递增出现', undefined, items[0].line, subject(items[0], 'reference')))
}

function addPathDiagnostics(values, document, taskId, field, diagnostics, options, allowDirectory) {
  for (const value of values) {
    const issue = allowDirectory ? workdirIssue(value, options) : referencePathIssue(value, options)
    if (issue !== null) diagnostics.push(makeDiagnostic(document, taskId, field, value, issue))
  }
}

function validatePathSet(task, document, diagnostics, options) {
  addPathDiagnostics(task.mainFiles, document, task.id, '主文件', diagnostics, options, false)
  addPathDiagnostics(task.relatedFiles, document, task.id, '关联文件', diagnostics, options, false)
  const rawSet = new Set()
  const keySet = new Set()
  for (const value of task.mainFiles.concat(task.relatedFiles)) {
    if (typeof value !== 'string' || value === '') continue
    const key = pathKey(value, options)
    if (keySet.has(key)) diagnostics.push(makeDiagnostic(document, task.id, '文件集合', value, '同一任务的主文件和关联文件不得重复'))
    keySet.add(key)
    rawSet.add(value)
  }
  task.fileSet = rawSet
  task.fileKeys = keySet
}

function validateResourceField(owner, document, taskId, diagnostics) {
  if (owner.resources.length > 1) diagnostics.push(makeDiagnostic(document, taskId, '独占资源', owner.resources.join('、'), '独占资源为可选单值字段，不得重复'))
  owner.resourceIds = []
  if (owner.resources.length === 1) {
    const parsed = parseResources(owner.resources[0])
    owner.resourceIds = parsed.ids
    if (parsed.issue !== null) diagnostics.push(makeDiagnostic(document, taskId, '独占资源', owner.resources[0], parsed.issue))
  }
}

function validatePointIds(file, document, taskId, diagnostics, label) {
  const seen = new Set()
  for (const point of file.points) {
    const id = pointIdentity(point)
    if (!MODIFICATION_POINT_RE.test(id)) diagnostics.push(makeDiagnostic(document, taskId, label, id, '修改点 ID 必须是 M 后接非零正整数'))
    if (seen.has(id)) diagnostics.push(makeDiagnostic(document, taskId, label, id, '同一文件内修改点 ID 不得重复'))
    seen.add(id)
  }
}

function validatePlanFileRecord(file, document, taskId, diagnostics, options) {
  const pathIssueValue = referencePathIssue(file.path, options)
  if (pathIssueValue !== null) diagnostics.push(makeDiagnostic(document, taskId, file.role === 'closure' ? '收尾文件' : file.role === 'main' ? '主文件' : '关联文件', file.path, pathIssueValue))
  if (file.operations.length !== 1) diagnostics.push(makeDiagnostic(document, taskId, '文件操作', file.operations.join('、'), '每个文件只允许一条文件操作'))
  const operation = file.operations.length === 1 ? file.operations[0] : ''
  if (operation !== '' && !FILE_OPERATION_RE.test(operation)) diagnostics.push(makeDiagnostic(document, taskId, '文件操作', operation, '文件操作只能是修改、新建、删除或生成'))
  const sourceEncodings = Array.isArray(file.sourceEncodings) ? file.sourceEncodings : []
  if (operation === '修改') {
    if (sourceEncodings.length === 0) diagnostics.push(makeDiagnostic(document, taskId, '源编码', '', '修改操作必须填写 encoding'))
    else if (sourceEncodings.length > 1) diagnostics.push(makeDiagnostic(document, taskId, '源编码', sourceEncodings.join('、'), '每个修改文件只允许一条源编码'))
    else if (canonicalEncodingOf(sourceEncodings[0]) === null) diagnostics.push(makeDiagnostic(document, taskId, '源编码', sourceEncodings[0], '不支持的编码标签：' + sourceEncodings[0]))
  } else if (sourceEncodings.length > 0) {
    diagnostics.push(makeDiagnostic(document, taskId, '源编码', sourceEncodings.join('、'), '只有修改操作可以填写 encoding'))
  }
  if (file.points.length === 0) diagnostics.push(makeDiagnostic(document, taskId, '修改点', '', '每个文件必须至少绑定一个修改点'))
  validatePointIds(file, document, taskId, diagnostics, '修改点')
  if (operation === '修改') {
    for (const point of file.points) {
      if (point.locations.length !== 1) diagnostics.push(makeDiagnostic(document, taskId, '修改位置', point.locations.join('、'), '每个修改点只允许一条修改位置'))
      if (point.anchors.length !== 1) diagnostics.push(makeDiagnostic(document, taskId, '定位锚点', point.anchors.join('、'), '每个修改点只允许一条定位锚点'))
      if (point.actions.filter((value) => value !== '').length === 0) diagnostics.push(makeDiagnostic(document, taskId, '修改', '', '修改操作的每个修改点必须有非空具体动作'))
      const location = point.locations.length === 1 ? point.locations[0] : ''
      const anchor = point.anchors.length === 1 ? point.anchors[0] : ''
      if (location === EMPTY_FILE_MARKER || anchor === EMPTY_FILE_MARKER) {
        if (file.points.length !== 1 || location !== EMPTY_FILE_MARKER || anchor !== EMPTY_FILE_MARKER) diagnostics.push(makeDiagnostic(document, taskId, '空文件', location + ' / ' + anchor, '空文件例外必须是唯一修改点，且修改位置与定位锚点都写“空文件”'))
      } else {
        if ((location !== '' || !(options !== null && options !== undefined && options.skipEmptyLocation === true)) && parseLocation(location) === null) diagnostics.push(makeDiagnostic(document, taskId, '修改位置', location, '修改位置必须是 L12 或 L12-34，端点须为安全正整数且不倒序'))
        if (anchor === '' || anchor.includes('\n') || anchor.includes('\r') || isPlaceholderAnchor(anchor)) diagnostics.push(makeDiagnostic(document, taskId, '定位锚点', anchor, '定位锚点必须是去首尾空白后的非空单行原文片段，不得使用文件级或执行时查找占位；省略号与略、从略、略过同样属占位'))
      }
      if (point.sources.length > 0 || point.commands.length > 0 || point.outputs.length > 0) diagnostics.push(makeDiagnostic(document, taskId, '生成字段', pointIdentity(point), '生成来源、生成命令和生成产物只能用于生成操作'))
    }
  } else if (operation === '新建' || operation === '删除' || operation === '生成') {
    if (file.points.length !== 1) diagnostics.push(makeDiagnostic(document, taskId, '修改点', String(file.points.length), operation + '操作只允许一个修改点'))
    const point = file.points.length === 1 ? file.points[0] : null
    if (point !== null) {
      if (point.actions.filter((value) => value !== '').length === 0) diagnostics.push(makeDiagnostic(document, taskId, '修改', pointIdentity(point), operation === '生成' ? '生成操作必须填写具体操作说明并描述产物' : operation + '操作必须填写具体操作说明'))
      if (point.locations.length > 0 || point.anchors.length > 0) diagnostics.push(makeDiagnostic(document, taskId, '修改位置', pointIdentity(point), operation + '操作不得伪填修改位置或原文锚点'))
      if (operation === '删除') {
        const action = point.actions.join(' ')
        if (!/(整文件|整个文件|全文件)/.test(action) || !/(理由|原因|因为)/.test(action) || !/(引用|调用|清理)/.test(action)) diagnostics.push(makeDiagnostic(document, taskId, '修改', action, '删除操作说明必须包含整文件删除、理由与引用清理'))
      }
      if (operation === '生成') {
        if (point.sources.filter((value) => value !== '').length === 0) diagnostics.push(makeDiagnostic(document, taskId, '生成来源', pointIdentity(point), '生成操作必须列出至少一个非空现有来源文件'))
        if (point.commands.filter((value) => value !== '').length !== 1) diagnostics.push(makeDiagnostic(document, taskId, '生成命令', point.commands.join('、'), '生成操作只允许一条非空生成命令'))
        for (const source of point.sources) {
          const issue = referencePathIssue(source, options)
          if (issue !== null) diagnostics.push(makeDiagnostic(document, taskId, '生成来源', source, issue))
          if (pathKey(source, options) === pathKey(file.path, options)) diagnostics.push(makeDiagnostic(document, taskId, '生成来源', source, '生成来源不得指向自身'))
        }
      } else if (point.sources.length > 0 || point.commands.length > 0 || point.outputs.length > 0) diagnostics.push(makeDiagnostic(document, taskId, '生成字段', pointIdentity(point), '生成来源、生成命令和生成产物只能用于生成操作'))
    }
  }
}

function validatePlanFileRecords(owner, document, taskId, diagnostics, options) {
  if (owner.files.length === 0) diagnostics.push(makeDiagnostic(document, taskId, '文件记录', '', '新合同必须为每个主、关联或收尾文件声明文件操作与修改点'))
  const expectedCount = (owner.mainFiles || []).length + (owner.relatedFiles || []).length + (owner.closureFiles || []).length
  if (owner.files.length !== expectedCount) diagnostics.push(makeDiagnostic(document, taskId, '文件记录', owner.files.length, '文件记录必须与主、关联、收尾文件逐一对应'))
  for (const file of owner.files) validatePlanFileRecord(file, document, taskId, diagnostics, options)
}

function validateAcceptanceFileRecord(file, document, taskId, diagnostics, options) {
  const pathIssueValue = referencePathIssue(file.path, options)
  if (pathIssueValue !== null) diagnostics.push(makeDiagnostic(document, taskId, file.role === 'closure' ? '收尾文件' : file.role === 'main' ? '主文件' : '关联文件', file.path, pathIssueValue))
  if (file.operations.length !== 1) diagnostics.push(makeDiagnostic(document, taskId, '文件操作', file.operations.join('、'), '验收中每个文件只允许一条文件操作'))
  const operation = file.operations.length === 1 ? file.operations[0] : ''
  if (operation !== '' && !FILE_OPERATION_RE.test(operation)) diagnostics.push(makeDiagnostic(document, taskId, '文件操作', operation, '文件操作只能是修改、新建、删除或生成'))
  if (file.points.length === 0) diagnostics.push(makeDiagnostic(document, taskId, '对应修改点', '', '每个验收文件必须绑定至少一个对应修改点'))
  validatePointIds(file, document, taskId, diagnostics, '对应修改点')
  for (const point of file.points) {
    if (point.locations.length !== 1) diagnostics.push(makeDiagnostic(document, taskId, '验收定位', point.locations.join('、'), '每个对应修改点只允许一条非空验收定位'))
    const expectations = point.expectations.filter((value) => value !== '')
    if (expectations.length === 0) diagnostics.push(makeDiagnostic(document, taskId, '期望', pointIdentity(point), '每个对应修改点必须有至少一条客观期望'))
    if (expectations.some(isAcceptancePlaceholder)) diagnostics.push(makeDiagnostic(document, taskId, '期望', expectations.join('、'), '客观期望不得使用同方案、同上、同前或纯 M 编号占位；省略号与略、从略、略过同样属占位'))
    const location = point.locations.length === 1 ? point.locations[0] : ''
    if (location === '' || location.includes('\n') || location.includes('\r') || isPlaceholderAnchor(location) || isAcceptancePlaceholder(location) || parseLocation(location) !== null) diagnostics.push(makeDiagnostic(document, taskId, '验收定位', location, '验收定位必须是修改后的符号、结构/行为条件或文件存在/不存在条件，不得使用同方案、同上、同前、纯 M 编号或旧行号占位；省略号与略、从略、略过同样属占位'))
  }
}
function validateAcceptanceFileRecords(owner, document, taskId, diagnostics, options) {
  if (owner.files.length === 0) diagnostics.push(makeDiagnostic(document, taskId, '文件记录', '', '新合同必须为每个主、关联或收尾文件声明文件操作与验收对应修改点'))
  const expectedCount = (owner.mainFiles || []).length + (owner.relatedFiles || []).length + (owner.closureFiles || []).length
  if (owner.files.length !== expectedCount) diagnostics.push(makeDiagnostic(document, taskId, '文件记录', owner.files.length, '验收文件记录必须与主、关联、收尾文件逐一对应'))
  for (const file of owner.files) validateAcceptanceFileRecord(file, document, taskId, diagnostics, options)
}

function validateTaskShape(task, document, isPlan, diagnostics, options) {
  if (task.title === '') diagnostics.push(makeDiagnostic(document, task.id, '标题', '', '任务标题不能为空', undefined, task.line))
  if (task.mainFiles.length !== 1) diagnostics.push(makeDiagnostic(document, task.id, '主文件', task.mainFiles.join('、'), '每个任务只允许一个非空主文件', undefined, task.line))
  validatePathSet(task, document, diagnostics, options)
  if (isPlan) {
    validatePlanFileRecords(task, document, task.id, diagnostics, options)
    if (task.groups.length !== 1) diagnostics.push(makeDiagnostic(document, task.id, '执行组', task.groups.join('、'), '每个方案任务只允许一个执行组', undefined, task.line))
    for (const group of task.groups) if (!GROUP_RE.test(group)) diagnostics.push(makeDiagnostic(document, task.id, '执行组', group, '执行组必须匹配 G1、G2 等正整数组名', undefined, task.line))
    if (task.dependencyFields.length !== 1) {
      diagnostics.push(makeDiagnostic(document, task.id, '依赖', task.dependencyFields.join('、'), '每个方案任务只允许一条依赖字段', undefined, task.line))
    } else {
      const parsed = parseDependencies(task.dependencyFields[0])
      task.dependencies = parsed.ids
      if (parsed.issue !== null) diagnostics.push(makeDiagnostic(document, task.id, '依赖', task.dependencyFields[0], parsed.issue, undefined, task.line))
    }
    if (task.dependencyReasons.length !== 1) diagnostics.push(makeDiagnostic(document, task.id, '依赖理由', task.dependencyReasons.join('、'), '每个方案任务只允许一条依赖理由', undefined, task.line))
    if (task.groupReasons.length !== 1) diagnostics.push(makeDiagnostic(document, task.id, '分组理由', task.groupReasons.join('、'), '每个方案任务只允许一条分组理由', undefined, task.line))
    if (task.modifications.length === 0) diagnostics.push(makeDiagnostic(document, task.id, '修改', '', '每个方案任务至少需要一条修改', undefined, task.line))
    if (task.selfChecks.length === 0) diagnostics.push(makeDiagnostic(document, task.id, '自检', '', '每个方案任务至少需要一条自检', undefined, task.line))
    if (task.dependencyReasons.length === 1) {
      const reason = task.dependencyReasons[0].trim()
      if (task.dependencies.length === 0 && reason !== '无') diagnostics.push(makeDiagnostic(document, task.id, '依赖理由', reason, '无依赖时依赖理由必须写“无”', undefined, task.line))
      if (task.dependencies.length > 0 && (reason === '' || reason === '无')) diagnostics.push(makeDiagnostic(document, task.id, '依赖理由', reason, '有依赖时依赖理由必须是非“无”的实现先后说明', undefined, task.line))
    }
    if (task.groupReasons.length === 1 && task.relatedFiles.length > 0 && task.groupReasons[0].trim() === '无') diagnostics.push(makeDiagnostic(document, task.id, '分组理由', task.groupReasons[0], '存在关联文件时必须说明不能安全拆分的原因', undefined, task.line))
    validateResourceField(task, document, task.id, diagnostics)
  } else {
    validateAcceptanceFileRecords(task, document, task.id, diagnostics, options)
    if (task.expectations.filter((value) => value !== '').length === 0) diagnostics.push(makeDiagnostic(document, task.id, '期望', task.expectations.join('、'), '验收任务至少需要一条非空期望', undefined, task.line))
    if (task.prohibitions.filter((value) => value !== '').length === 0) diagnostics.push(makeDiagnostic(document, task.id, '禁止', task.prohibitions.join('、'), '验收任务至少需要一条非空禁止', undefined, task.line))
    if (task.formalAcceptance.length !== 1) diagnostics.push(makeDiagnostic(document, task.id, '正式验收', task.formalAcceptance.join('、'), '每个验收任务只允许一条正式验收引用列表', undefined, task.line))
    if (task.formalAcceptance.length === 1) {
      const parsed = parseCheckRefs(task.formalAcceptance[0])
      task.checkRefs = parsed.ids
      if (parsed.issue !== null) diagnostics.push(makeDiagnostic(document, task.id, '正式验收', task.formalAcceptance[0], parsed.issue, undefined, task.line))
    }
  }
}

function graphCycles(nodes, edges) {
  const colors = new Map()
  const stack = []
  const cycles = []
  const cycleKeys = new Set()
  const visit = (node) => {
    colors.set(node, 1)
    stack.push(node)
    for (const next of edges.get(node) || []) {
      if (colors.get(next) === 1) {
        const start = stack.indexOf(next)
        const cycle = stack.slice(start).concat(next)
        const key = cycle.join('>')
        if (!cycleKeys.has(key)) { cycleKeys.add(key); cycles.push(cycle) }
      } else if (colors.get(next) !== 2) visit(next)
    }
    stack.pop()
    colors.set(node, 2)
  }
  for (const node of nodes) if (colors.get(node) === undefined) visit(node)
  return cycles
}

function groupSort(left, right) {
  const a = Number(String(left).slice(1))
  const b = Number(String(right).slice(1))
  return a - b || String(left).localeCompare(String(right))
}

function firstTaskForGroup(tasks, group) {
  const task = tasks.find((item) => item.groups[0] === group)
  return task === undefined ? null : task.id
}

function validatePlanRelations(tasks, diagnostics, options) {
  const byId = new Map()
  for (const task of tasks) if (!byId.has(task.id)) byId.set(task.id, task)
  const taskEdges = new Map(tasks.map((task) => [task.id, []]))
  for (const task of tasks) {
    for (const dependency of task.dependencies) {
      if (!byId.has(dependency)) {
        diagnostics.push(makeDiagnostic('plan', task.id, '依赖', '[任务' + dependency + ']', '依赖引用的任务 ID 不存在'))
        continue
      }
      if (dependency === task.id) {
        diagnostics.push(makeDiagnostic('plan', task.id, '依赖', '[任务' + dependency + ']', '任务不得依赖自身'))
        continue
      }
      taskEdges.get(task.id).push(dependency)
    }
  }
  for (const cycle of graphCycles(Array.from(taskEdges.keys()).sort((a, b) => a - b), taskEdges)) diagnostics.push(makeDiagnostic('plan', cycle[0], '依赖', cycle.map((id) => '[任务' + id + ']').join('→'), '任务依赖存在环'))

  const groupEdges = new Map()
  for (const task of tasks) {
    const group = task.groups[0]
    if (typeof group === 'string' && GROUP_RE.test(group) && !groupEdges.has(group)) groupEdges.set(group, [])
  }
  for (const task of tasks) {
    const source = task.groups[0]
    if (!groupEdges.has(source)) continue
    for (const dependency of task.dependencies) {
      const targetTask = byId.get(dependency)
      if (targetTask === undefined) continue
      const target = targetTask.groups[0]
      if (!GROUP_RE.test(target) || source === target) continue
      const edges = groupEdges.get(source)
      if (!edges.includes(target)) edges.push(target)
      if (!groupEdges.has(target)) groupEdges.set(target, [])
    }
  }
  for (const cycle of graphCycles(Array.from(groupEdges.keys()).sort(groupSort), groupEdges)) diagnostics.push(makeDiagnostic('plan', firstTaskForGroup(tasks, cycle[0]), '执行组', cycle.join('→'), '执行组依赖存在环'))

  const fileOwners = new Map()
  for (const task of tasks) {
    const group = task.groups[0]
    for (const file of task.fileKeys) {
      if (!fileOwners.has(file)) fileOwners.set(file, [])
      const owners = fileOwners.get(file)
      if (!owners.some((owner) => owner.id === task.id)) owners.push({ id: task.id, group })
    }
  }
  for (const [file, owners] of fileOwners) if (owners.length > 1) diagnostics.push(makeDiagnostic('plan', owners[0].id, '文件集合', file, '不同数字任务不得重复使用主文件或关联文件，即使属于同一执行组也不允许'))

  const groups = new Map()
  for (const task of tasks) {
    const group = task.groups[0]
    if (!GROUP_RE.test(group)) continue
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(task)
  }
  for (const [group, members] of groups) {
    if (members.length <= 1) continue
    const reason = members[0].groupReasons[0] === undefined ? '' : members[0].groupReasons[0].trim()
    if (reason === '' || reason === '无') diagnostics.push(makeDiagnostic('plan', members[0].id, '分组理由', reason, '同一执行组包含多个任务时必须使用相同且非“无”的分组理由'))
    for (const member of members) if (member.groupReasons.length === 1 && member.groupReasons[0].trim() !== reason) diagnostics.push(makeDiagnostic('plan', member.id, '分组理由', member.groupReasons[0], '同一执行组多个任务的分组理由必须完全相同'))
  }

  const resourceOwners = new Map()
  for (const task of tasks) {
    for (const resource of task.resourceIds) {
      const group = task.groups[0]
      if (!resourceOwners.has(resource)) resourceOwners.set(resource, { group, taskId: task.id })
      else if (resourceOwners.get(resource).group !== group) diagnostics.push(makeDiagnostic('plan', task.id, '独占资源', resource, '相同独占资源的数字任务必须归入同一执行组'))
    }
  }
}

function fileRecordKey(file, options) {
  return String(file.role || '') + '|' + pathKey(file.path, options)
}

function pointIdSet(file) {
  return new Set(file.points.map((point) => pointIdentity(point)))
}

function equalStringSets(left, right) {
  if (left.size !== right.size) return false
  for (const value of left) if (!right.has(value)) return false
  return true
}

function validateFileRecordMapping(planOwner, checklistOwner, documentLabel, diagnostics, options) {
  const report = blockDiagnosticReporter(diagnostics, documentLabel, { kind: planOwner.kind, id: planOwner.id })
  const planFiles = new Map()
  const checklistFiles = new Map()
  for (const file of planOwner.files || []) if (!planFiles.has(fileRecordKey(file, options))) planFiles.set(fileRecordKey(file, options), file)
  for (const file of checklistOwner.files || []) if (!checklistFiles.has(fileRecordKey(file, options))) checklistFiles.set(fileRecordKey(file, options), file)
  const keys = new Set(Array.from(planFiles.keys()).concat(Array.from(checklistFiles.keys())))
  for (const key of keys) {
    const planFile = planFiles.get(key)
    const checklistFile = checklistFiles.get(key)
    if (planFile === undefined) {
      report('文件记录', key, '方案缺少验收中的文件记录')
      continue
    }
    if (checklistFile === undefined) {
      report('文件记录', key, '方案文件缺少验收对应文件记录')
      continue
    }
    const planOperation = planFile.operations.length === 1 ? planFile.operations[0] : ''
    const checklistOperation = checklistFile.operations.length === 1 ? checklistFile.operations[0] : ''
    if (planOperation !== checklistOperation) report('文件操作', planFile.path + '：' + planOperation + ' <> ' + checklistOperation, '方案与验收的同文件操作必须一致')
    if (!equalStringSets(pointIdSet(planFile), pointIdSet(checklistFile))) report('修改点', planFile.path, '方案与验收的同文件修改点 ID 集合必须精确一致')
  }
}

function validateCrossDocument(plan, checklist, diagnostics, options) {
  const planById = new Map()
  const checklistById = new Map()
  for (const task of plan.tasks) if (!planById.has(task.id)) planById.set(task.id, task)
  for (const task of checklist.tasks) if (!checklistById.has(task.id)) checklistById.set(task.id, task)
  const allIds = Array.from(new Set(Array.from(planById.keys()).concat(Array.from(checklistById.keys())))).sort((a, b) => a - b)
  for (const id of allIds) {
    const planTask = planById.get(id)
    const checklistTask = checklistById.get(id)
    if (planTask === undefined) { diagnostics.push(makeDiagnostic('plan/checklist', id, '任务ID', id, '方案缺少验收中存在的任务 ID')); continue }
    if (checklistTask === undefined) { diagnostics.push(makeDiagnostic('plan/checklist', id, '任务ID', id, '验收缺少方案中存在的任务 ID')); continue }
    if ((planTask.mainFiles[0] || '') !== (checklistTask.mainFiles[0] || '') && pathKey(planTask.mainFiles[0] || '', options) !== pathKey(checklistTask.mainFiles[0] || '', options)) diagnostics.push(makeDiagnostic('plan/checklist', id, '主文件', (planTask.mainFiles[0] || '') + ' <> ' + (checklistTask.mainFiles[0] || ''), '方案与验收的主文件必须一致'))
    const planSet = new Set(planTask.mainFiles.concat(planTask.relatedFiles).map((value) => pathKey(value, options)))
    const checklistSet = new Set(checklistTask.mainFiles.concat(checklistTask.relatedFiles).map((value) => pathKey(value, options)))
    if (!equalStringSets(planSet, checklistSet)) diagnostics.push(makeDiagnostic('plan/checklist', id, '文件集合', Array.from(planTask.fileSet).join('、') + ' <> ' + Array.from(checklistTask.fileSet).join('、'), '方案与验收的主文件加关联文件集合必须一致'))
    validateFileRecordMapping(planTask, checklistTask, 'plan/checklist', diagnostics, options)
  }
  if ((plan.closure === null) !== (checklist.closure === null)) diagnostics.push(makeDiagnostic('plan/checklist', null, '收尾', '', '方案与验收必须同时存在或同时省略收尾'))
  if (plan.closure !== null && checklist.closure !== null) {
    const planClosureFiles = new Set(plan.closure.closureFiles.map((value) => pathKey(value, options)))
    const checklistClosureFiles = new Set(checklist.closure.closureFiles.map((value) => pathKey(value, options)))
    if (!equalStringSets(planClosureFiles, checklistClosureFiles)) diagnostics.push(makeDiagnostic('plan/checklist', null, '收尾文件', plan.closure.closureFiles.join('、') + ' <> ' + checklist.closure.closureFiles.join('、'), '方案与验收的收尾文件集合必须一致'))
    validateFileRecordMapping(plan.closure, checklist.closure, 'plan/checklist', diagnostics, options)
  }
}

function blockDiagnosticReporter(diagnostics, document, owner) {
  const context = { kind: owner?.kind, id: owner?.id }
  const taskId = owner?.kind === 'task' ? owner.id : null
  return (field, value, message, fieldLine) => {
    const hasFieldLine = Number.isInteger(fieldLine)
    diagnostics.push(makeDiagnostic(document, taskId, field, value, message, undefined,
      hasFieldLine ? fieldLine : owner?.line, { ...context, lineKind: hasFieldLine ? 'actual' : 'reference' }))
  }
}

// 旧的通用字段校验不接收区块对象；调用后只补齐本次新增诊断的归属。
function attributeBlockDiagnostics(diagnostics, start, owner) {
  for (let i = start; i < diagnostics.length; i += 1) {
    const diagnostic = diagnostics[i]
    if (diagnostic.kind !== 'document') continue
    diagnostic.kind = owner.kind
    diagnostic.subjectId = owner.id ?? null
    diagnostic.line = owner.line
    diagnostic.lineKind = 'reference'
  }
}

function validateClosure(closure, document, isPlan, tasks, diagnostics, options) {
  if (closure === null) return
  const start = diagnostics.length
  const report = blockDiagnosticReporter(diagnostics, document, closure)
  if (isPlan) {
    addPathDiagnostics(closure.closureFiles, document, null, '收尾文件', diagnostics, options, false)
    if (closure.closureFiles.length > 0) validatePlanFileRecords(closure, document, null, diagnostics, options)
    const rawSet = new Set()
    const keySet = new Set()
    for (const value of closure.closureFiles) {
      const key = pathKey(value, options)
      if (keySet.has(key)) report('收尾文件', value, '收尾文件不得重复')
      keySet.add(key)
      rawSet.add(value)
    }
    closure.fileSet = rawSet
    closure.fileKeys = keySet
    if (closure.closureDependencies.length !== 1) report('收尾依赖', closure.closureDependencies.join('、'), '收尾只允许一条收尾依赖')
    else {
      const parsed = parseDependencies(closure.closureDependencies[0])
      closure.dependencies = parsed.ids
      if (parsed.issue !== null) report('收尾依赖', closure.closureDependencies[0], '收尾依赖必须列出全部数字任务')
    }
    if (closure.closureActions.length === 0) report('收尾动作', '', '收尾至少需要一条收尾动作')
    if (closure.selfChecks.length === 0) report('自检', '', '收尾至少需要一条自检')
    validateResourceField(closure, document, null, diagnostics)
    const allIds = new Set(tasks.map((task) => task.id))
    if (closure.dependencies.length !== allIds.size || closure.dependencies.some((id) => !allIds.has(id)) || new Set(closure.dependencies).size !== allIds.size) report('收尾依赖', closure.dependencies.map((id) => '[任务' + id + ']').join('、'), '收尾依赖须覆盖全部数字任务且不得重复')
    for (const file of closure.fileKeys) if (tasks.some((task) => task.fileKeys.has(file))) report('收尾文件', file, '收尾文件不得与数字任务修改文件重叠')
  } else {
    addPathDiagnostics(closure.closureFiles, document, null, '收尾文件', diagnostics, options, false)
    if (closure.closureFiles.length > 0) validateAcceptanceFileRecords(closure, document, null, diagnostics, options)
    const rawSet = new Set()
    const keySet = new Set()
    for (const value of closure.closureFiles) {
      const key = pathKey(value, options)
      if (keySet.has(key)) report('收尾文件', value, '收尾文件不得重复')
      keySet.add(key)
      rawSet.add(value)
    }
    closure.fileSet = rawSet
    closure.fileKeys = keySet
    if (closure.fileKeys.size > 0 && tasks.some((task) => Array.from(closure.fileKeys).some((file) => task.fileKeys.has(file)))) report('收尾文件', Array.from(closure.fileSet).join('、'), '收尾文件不得与数字任务修改文件重叠')
    if (closure.expectations.filter((value) => value !== '').length === 0) report('期望', '', '验收收尾至少需要一条期望')
    if (closure.prohibitions.filter((value) => value !== '').length === 0) report('禁止', '', '验收收尾至少需要一条禁止')
    if (closure.formalAcceptance.length !== 1) report('正式验收', closure.formalAcceptance.join('、'), '验收收尾只允许一条正式验收引用列表')
    if (closure.formalAcceptance.length === 1) {
      const parsed = parseCheckRefs(closure.formalAcceptance[0])
      closure.checkRefs = parsed.ids
      if (parsed.issue !== null) report('正式验收', closure.formalAcceptance[0], parsed.issue)
    }
  }
  attributeBlockDiagnostics(diagnostics, start, closure)
}

function validateGlobal(global, diagnostics) {
  if (global === null) return
  const report = blockDiagnosticReporter(diagnostics, 'checklist', global)
  if (global.expectations.filter((value) => value !== '').length === 0) report('期望', '', '全局验收至少需要一条期望')
  if (global.prohibitions.filter((value) => value !== '').length === 0) report('禁止', '', '全局验收至少需要一条禁止')
  if (global.formalAcceptance.length !== 1) report('正式验收', global.formalAcceptance.join('、'), '全局验收只允许一条正式验收引用列表')
  if (global.formalAcceptance.length === 1) {
    const parsed = parseCheckRefs(global.formalAcceptance[0])
    global.checkRefs = parsed.ids
    if (parsed.issue !== null) report('正式验收', global.formalAcceptance[0], parsed.issue)
  }
}

function validateChecks(parsed, diagnostics, options) {
  if (parsed.checks.length === 0) diagnostics.push(makeDiagnostic('checklist', null, '检查块', '', '验收至少需要一个检查定义'))
  validateIds(parsed.checks, 'checklist', diagnostics, '检查')
  const signatureOwners = new Map()
  const resourceOwners = new Map()
  const checkById = new Map()
  for (const check of parsed.checks) {
    checkById.set(check.id, check)
    const report = blockDiagnosticReporter(diagnostics, 'checklist', check)
    if (check.title === '') report('标题', '', '检查标题不能为空')
    if (check.reviewGroups.length !== 1) report('验收组', check.reviewGroups.join('、'), '每个检查只允许一个验收组')
    if (check.reviewGroups.length === 1 && !REVIEW_GROUP_RE.test(check.reviewGroups[0])) report('验收组', check.reviewGroups[0], '验收组必须匹配 R1、R2 等正整数组名', check.fieldLines?.get('reviewGroups')?.[0])
    if (check.evidenceModes.length !== 1) report('取证方式', check.evidenceModes.join('、'), '每个检查只允许一个取证方式')
    if (check.evidenceModes.length === 1 && check.evidenceModes[0] !== '只读复核' && check.evidenceModes[0] !== '执行取证') report('取证方式', check.evidenceModes[0], '取证方式只能是“只读复核”或“执行取证”', check.fieldLines?.get('evidenceModes')?.[0])
    if (check.workdirs.length !== 1) report('工作目录', check.workdirs.join('、'), '每个检查只允许一个工作目录')
    let workdirValid = false
    if (check.workdirs.length === 1) {
      const issue = workdirIssue(check.workdirs[0], options)
      workdirValid = issue === null
      if (issue !== null) report('工作目录', check.workdirs[0], issue, check.fieldLines?.get('workdirs')?.[0])
    }
    if (check.checks.filter((value) => value !== '').length === 0) report('检查', '', '每个检查至少需要一条检查动作')
    if (check.evidence.filter((value) => value !== '').length === 0) report('验收证据', '', '每个检查至少需要一条验收证据')
    const firstResourceDiagnostic = diagnostics.length
    validateResourceField(check, 'checklist', null, diagnostics)
    attributeBlockDiagnostics(diagnostics, firstResourceDiagnostic, check)
    if (check.reviewGroups.length === 1 && check.evidenceModes.length === 1 && workdirValid) {
      const signature = JSON.stringify([check.evidenceModes[0], workdirKey(check.workdirs[0], options), check.checks])
      if (signatureOwners.has(signature)) report('检查', check.title, DUPLICATE_CHECK_MESSAGE)
      else signatureOwners.set(signature, check.id)
    }
    if (check.reviewGroups.length === 1 && REVIEW_GROUP_RE.test(check.reviewGroups[0])) {
      const group = check.reviewGroups[0]
      for (const resource of check.resourceIds) {
        if (!resourceOwners.has(resource)) resourceOwners.set(resource, group)
        else if (resourceOwners.get(resource) !== group) report('独占资源', resource, '相同独占资源的检查必须归入同一验收组')
      }
    }
  }
  const allCheckIds = new Set(parsed.checks.map((check) => check.id))
  const attachRefs = (owner, taskId) => {
    if (owner === null || owner === undefined || owner.formalAcceptance.length !== 1) return
    const parsedRefs = parseCheckRefs(owner.formalAcceptance[0])
    owner.checkRefs = parsedRefs.ids
    if (parsedRefs.issue !== null) return
    for (const id of owner.checkRefs) {
      if (!allCheckIds.has(id)) diagnostics.push(makeDiagnostic('checklist', taskId, '正式验收', '[检查' + id + ']', '正式验收引用的检查 ID 不存在', undefined, owner.line, { kind: owner.kind, id: owner.id, lineKind: 'reference' }))
      const check = checkById.get(id)
      if (check === undefined) continue
      if (owner.kind === 'task') check.coverageTasks.push(owner.id)
      else if (owner.kind === 'closure') check.coverageClosure = true
      else if (owner.kind === 'global') check.coverageGlobal = true
    }
  }
  for (const task of parsed.tasks) attachRefs(task, task.id)
  attachRefs(parsed.closure, null)
  attachRefs(parsed.global, null)
  for (const check of parsed.checks) {
    check.coverageTasks = Array.from(new Set(check.coverageTasks)).sort((a, b) => a - b)
    if (!check.coverageTasks.length && !check.coverageClosure && !check.coverageGlobal) blockDiagnosticReporter(diagnostics, 'checklist', check)('检查' + check.id, check.title, '检查定义不得成为孤儿，至少被任务、收尾或全局验收引用一次')
  }
  return { checkById }
}

function sortIds(ids) {
  return Array.from(new Set(ids)).sort((a, b) => a - b)
}

function buildInternalOrder(members, byId) {
  const memberIds = members.map((task) => task.id).sort((a, b) => a - b)
  const indegree = new Map(memberIds.map((id) => [id, 0]))
  const next = new Map(memberIds.map((id) => [id, []]))
  for (const id of memberIds) {
    const task = byId.get(id)
    for (const dependency of task.dependencies) {
      if (!indegree.has(dependency)) continue
      indegree.set(id, indegree.get(id) + 1)
      next.get(dependency).push(id)
    }
  }
  const queue = memberIds.filter((id) => indegree.get(id) === 0)
  const order = []
  while (queue.length > 0) {
    queue.sort((a, b) => a - b)
    const id = queue.shift()
    order.push(id)
    for (const child of next.get(id) || []) {
      indegree.set(child, indegree.get(child) - 1)
      if (indegree.get(child) === 0) queue.push(child)
    }
  }
  return order.length === memberIds.length ? order : memberIds
}

function summarizeFileRecord(file, document) {
  return {
    path: file.path,
    role: file.role,
    operation: file.operations.length === 1 ? file.operations[0] : '',
    encoding: Array.isArray(file.sourceEncodings) && file.sourceEncodings.length > 0 ? (canonicalEncodingOf(file.sourceEncodings[0]) ?? '') : '',
    points: file.points.map((point) => {
      const locations = Array.isArray(point.locations) ? point.locations : []
      const anchors = Array.isArray(point.anchors) ? point.anchors : []
      return {
        id: pointIdentity(point),
        modificationLocation: document === 'plan' && locations.length > 0 ? locations[0] : '',
        anchor: anchors.length > 0 ? anchors[0] : '',
        actions: Array.isArray(point.actions) ? point.actions.slice() : [],
        generationSources: Array.isArray(point.sources) ? point.sources.slice() : [],
        generationCommands: Array.isArray(point.commands) ? point.commands.slice() : [],
        generationOutputs: Array.isArray(point.outputs) ? point.outputs.slice() : [],
        acceptanceLocation: document === 'checklist' && locations.length > 0 ? locations[0] : '',
        expectations: Array.isArray(point.expectations) ? point.expectations.slice() : []
      }
    })
  }
}

function buildSummary(plan, checklist) {
  // spec 模型直通：适配器在 lib/save-plan-model-summary.js，仍复用这同一份 buildSummary 本体。
  if (checklist === undefined && isModelSpec(plan)) return buildSummaryFromModel(plan)
  const taskById = new Map(plan.tasks.map((task) => [task.id, task]))
  const files = new Set()
  for (const task of plan.tasks) for (const key of task.fileKeys) files.add(key)
  const closureFiles = new Set(plan.closure === null ? [] : Array.from(plan.closure.fileKeys))
  const taskFileCount = files.size
  const fileCount = taskFileCount + closureFiles.size
  const groupMap = new Map()
  for (const task of plan.tasks) {
    const group = task.groups[0]
    if (!groupMap.has(group)) groupMap.set(group, [])
    groupMap.get(group).push(task)
  }
  const groupIds = Array.from(groupMap.keys()).sort(groupSort)
  const groups = groupIds.map((group) => {
    const members = groupMap.get(group)
    const external = []
    const resources = []
    for (const task of members) {
      for (const dependency of task.dependencies) {
        const dependencyTask = taskById.get(dependency)
        if (dependencyTask !== undefined && dependencyTask.groups[0] !== group) external.push(dependencyTask.groups[0])
      }
      resources.push(...task.resourceIds)
    }
    const groupDependsOn = Array.from(new Set(external)).sort(groupSort)
    return {
      id: group,
      group,
      members: members.map((task) => task.id).sort((a, b) => a - b),
      internalOrder: buildInternalOrder(members, taskById),
      groupDependsOn,
      externalDependencies: groupDependsOn.slice(),
      initialState: groupDependsOn.length === 0 ? 'eligible' : 'waiting',
      staticEligibility: groupDependsOn.length === 0 ? 'initially-eligible' : 'waits-for-prerequisite-delivery',
      resources: Array.from(new Set(resources))
    }
  })
  const checklistById = new Map(checklist.tasks.map((task) => [task.id, task]))
  const tasks = plan.tasks.map((task) => {
    const checklistTask = checklistById.get(task.id)
    return {
      id: task.id,
      title: task.title,
      mainFiles: task.mainFiles.slice(),
      relatedFiles: task.relatedFiles.slice(),
      files: task.mainFiles.concat(task.relatedFiles),
      fileRecords: task.files.map((file) => summarizeFileRecord(file, 'plan')),
      acceptanceFileRecords: checklistTask === undefined ? [] : checklistTask.files.map((file) => summarizeFileRecord(file, 'checklist')),
      executionGroup: task.groups[0],
      group: task.groups[0],
      dependencies: task.dependencies.slice(),
      dependencyReason: task.dependencyReasons[0] || '',
      groupReason: task.groupReasons[0] || '',
      modifications: task.modifications.slice(),
      selfChecks: task.selfChecks.slice(),
      resources: task.resourceIds.slice()
    }
  })
  const checks = checklist.checks.map((check) => ({
    id: check.id,
    title: check.title,
    reviewGroup: check.reviewGroups[0],
    evidenceMode: check.evidenceModes[0],
    workdir: check.workdirs[0],
    checks: check.checks.slice(),
    evidence: check.evidence.slice(),
    coverage: { tasks: sortIds(check.coverageTasks), closure: check.coverageClosure === true, global: check.coverageGlobal === true },
    coverageKey: ['tasks:' + sortIds(check.coverageTasks).join(','), check.coverageClosure ? 'closure' : '', check.coverageGlobal ? 'global' : ''].filter((value) => value !== '').join('|'),
    resources: check.resourceIds.slice()
  }))
  const reviewGroupMap = new Map()
  for (const check of checklist.checks) {
    const group = check.reviewGroups[0]
    if (!reviewGroupMap.has(group)) reviewGroupMap.set(group, [])
    reviewGroupMap.get(group).push(check)
  }
  const reviewGroups = Array.from(reviewGroupMap.keys()).sort(groupSort).map((group) => {
    const members = reviewGroupMap.get(group)
    return {
      id: group,
      reviewGroup: group,
      checks: members.map((check) => check.id),
      coverage: { tasks: sortIds(members.flatMap((check) => check.coverageTasks)), closure: members.some((check) => check.coverageClosure), global: members.some((check) => check.coverageGlobal) }
    }
  })
  const closure = plan.closure === null ? null : {
    files: plan.closure.closureFiles.slice(),
    dependencies: plan.closure.dependencies.slice(),
    actions: plan.closure.closureActions.slice(),
    selfChecks: plan.closure.selfChecks.slice(),
    resources: plan.closure.resourceIds.slice(),
    checkRefs: checklist.closure === null ? [] : checklist.closure.checkRefs.slice(),
    fileRecords: plan.closure.files.map((file) => summarizeFileRecord(file, 'plan')),
    acceptanceFileRecords: checklist.closure === null ? [] : checklist.closure.files.map((file) => summarizeFileRecord(file, 'checklist')),
    coverageKey: 'closure'
  }
  const globalAcceptance = checklist.global === null ? null : {
    expectations: checklist.global.expectations.slice(),
    prohibitions: checklist.global.prohibitions.slice(),
    checkRefs: checklist.global.checkRefs.slice(),
    coverageKey: 'global'
  }
  return {
    taskCount: plan.tasks.length,
    taskFileCount,
    fileCount,
    closureFileCount: closureFiles.size,
    totalFileCount: fileCount,
    groupCount: groupIds.length,
    reviewGroupCount: reviewGroups.length,
    checkCount: checks.length,
    hasClosure: plan.closure !== null,
    hasGlobalAcceptance: checklist.global !== null,
    tasks,
    groups,
    checks,
    reviewGroups,
    closure,
    globalAcceptance,
    global: globalAcceptance
  }
}

// 汇总本体注入模型直通模块：全仓只有这一份 buildSummary，适配器只做形状适配。
bindSummaryBuilder(buildSummary)

function formatDiagnostic(diagnostic) {
  const { document, subject, position } = diagnosticContext(diagnostic)
  const value = String(diagnostic.value || '').replace(/[\r\n]+/g, ' ').slice(0, 240)
  return '- ' + document + ' ' + subject + ' 字段「' + diagnostic.field + '」值「' + value + '」：' + diagnostic.message + position + '；修复建议：' + diagnostic.template
}

function finalizeFailure(diagnostics) {
  const shown = diagnostics.slice(0, MAX_DIAGNOSTICS)
  const remaining = diagnostics.length - shown.length
  let error = CONTRACT_ERROR_PREFIX + '（共 ' + diagnostics.length + ' 条诊断）：\n' + shown.map(formatDiagnostic).join('\n')
  if (remaining > 0) error += '\n- 其余剩余 ' + remaining + ' 条诊断已省略'
  return { ok: false, diagnostics: shown, diagnosticCount: diagnostics.length, remaining, error }
}

// 备份块合同校验：期望集合取方案卷任务与收尾文件里 operation 为修改或删除且路径非空的文件，
// 先任务后收尾、按 pathKey 去重；缺块、目录行、清单缺多与两卷不一致都在这里逐条点名。
const BACKUP_OPERATION_LABELS = new Set(['修改', '删除'])

function collectBackupExpectation(parsedPlan, options) {
  const paths = []
  const seen = new Set()
  const collect = (owner) => {
    if (owner === null || typeof owner !== 'object' || !Array.isArray(owner.files)) return
    for (const file of owner.files) {
      if (file === null || typeof file !== 'object') continue
      if (!Array.isArray(file.operations) || !file.operations.some((operation) => BACKUP_OPERATION_LABELS.has(operation))) continue
      const path = typeof file.path === 'string' ? file.path.trim() : ''
      if (path === '') continue
      const key = pathKey(path, options)
      if (seen.has(key)) continue
      seen.add(key)
      paths.push({ key, path })
    }
  }
  for (const task of parsedPlan.tasks) collect(task)
  collect(parsedPlan.closure)
  return paths
}

function dedupeBackupPaths(values, options) {
  const seen = new Set()
  const paths = []
  for (const value of Array.isArray(values) ? values : []) {
    const path = typeof value === 'string' ? value.trim() : ''
    const key = pathKey(path, options)
    if (seen.has(key)) continue
    seen.add(key)
    paths.push({ key, path })
  }
  return paths
}

function sameBackupKeys(left, right) {
  if (left.length !== right.length) return false
  return left.every((key, index) => key === right[index])
}

function validateBackupBlock(parsedPlan, parsedChecklist, diagnostics, options) {
  const expected = collectBackupExpectation(parsedPlan, options)
  const expectedKeys = new Set(expected.map((item) => item.key))
  const planBackup = parsedPlan.backup === undefined ? null : parsedPlan.backup
  const checklistBackup = parsedChecklist.backup === undefined ? null : parsedChecklist.backup
  if (planBackup === null) {
    if (expected.length > 0) {
      diagnostics.push(makeDiagnostic('plan', null, '备份文件块', expected.map((item) => item.path).join('、'),
        '方案含修改或删除操作的文件，必须声明一个备份文件块，写明备份目录与全部待备份文件',
        '在卷首说明之后与首个任务之前补一个备份文件块，备份目录写 .extra-plan/ 下的实际目录，备份文件逐条列出实际路径'))
    }
    if (checklistBackup !== null) {
      diagnostics.push(makeDiagnostic('checklist', null, '备份文件块', dedupeBackupPaths(checklistBackup.backupFiles, options).map((item) => item.path).join('、'),
        '方案没有备份文件块，验收不得单独声明备份目录与备份文件',
        '删除验收中的备份文件块，或按方案补齐两份一致的备份目录与文件清单'))
    }
    return
  }
  const planDirs = dedupeBackupPaths(planBackup.backupDirs, options)
  if (planDirs.length !== 1) {
    diagnostics.push(makeDiagnostic('plan', null, '备份目录', planDirs.map((item) => item.path).join('、'),
      '备份文件块只允许一条备份目录行',
      '保留一条只写实际目录的备份目录行，删除多余行或补齐缺失行'))
  } else {
    const backupDirIssue = pathIssue(planDirs[0].path)
    if (backupDirIssue !== null) {
      diagnostics.push(makeDiagnostic('plan', null, '备份目录', planDirs[0].path,
        '备份目录必须是工作区内的相对目录：' + backupDirIssue,
        '把备份目录改写为工作区内的相对目录，例如 .extra-plan/backup-20260101000000'))
    }
  }
  const declared = dedupeBackupPaths(planBackup.backupFiles, options)
  const declaredKeys = new Set(declared.map((item) => item.key))
  for (const item of expected) {
    if (!declaredKeys.has(item.key)) {
      diagnostics.push(makeDiagnostic('plan', null, '备份文件', item.path,
        '备份文件清单缺少需要备份的文件',
        '把该文件按实际路径逐条写入备份文件清单'))
    }
  }
  for (const item of declared) {
    if (!expectedKeys.has(item.key)) {
      diagnostics.push(makeDiagnostic('plan', null, '备份文件', item.path,
        '备份文件清单多出不需要备份的文件',
        '删除该条；备份文件只列修改或删除操作的文件'))
    }
  }
  if (checklistBackup === null) {
    diagnostics.push(makeDiagnostic('checklist', null, '备份文件块', '',
      '方案声明了备份文件块，验收必须写出完全相同的备份目录与文件清单',
      '验收卷首补一个备份文件块，备份目录与文件清单与方案一致'))
    return
  }
  const checklistDirs = dedupeBackupPaths(checklistBackup.backupDirs, options)
  if (!sameBackupKeys(planDirs.map((item) => item.key), checklistDirs.map((item) => item.key))) {
    diagnostics.push(makeDiagnostic('checklist', null, '备份目录', checklistDirs.map((item) => item.path).join('、'),
      '验收的备份目录必须与方案的备份目录完全相同',
      '按方案逐字改写验收的备份目录行'))
  }
  const checklistFiles = dedupeBackupPaths(checklistBackup.backupFiles, options)
  const checklistKeys = new Set(checklistFiles.map((item) => item.key))
  for (const item of declared) {
    if (!checklistKeys.has(item.key)) {
      diagnostics.push(makeDiagnostic('checklist', null, '备份文件', item.path,
        '验收的备份文件清单缺少方案中的文件',
        '把该文件按实际路径补进验收的备份文件清单'))
    }
  }
  for (const item of checklistFiles) {
    if (!declaredKeys.has(item.key)) {
      diagnostics.push(makeDiagnostic('checklist', null, '备份文件', item.path,
        '验收的备份文件清单多出方案中没有的文件',
        '删除该条，使验收与方案的备份文件清单一致'))
    }
  }
}

export function validateSavePlanContract(plan, checklist, options) {
  if (plan !== null && typeof plan === 'object' && typeof plan.plan === 'string' && (checklist === undefined || typeof checklist !== 'string')) {
    if (options === undefined && checklist !== undefined && checklist !== null && typeof checklist === 'object') options = checklist
    checklist = plan.checklist
    plan = plan.plan
  }
  const diagnostics = []
  const parsedPlan = parseTaskDocument(plan, 'plan', options)
  const parsedChecklist = parseTaskDocument(checklist, 'checklist')
  for (const parsed of [parsedPlan, parsedChecklist]) {
    if (parsed.tasks.length > SAVE_PLAN_LIMITS.maxTasks) {
      diagnostics.push(makeDiagnostic(parsed.document, null, '任务数', parsed.tasks.length,
        '任务数不得超过 ' + SAVE_PLAN_LIMITS.maxTasks + ' 个；请按批次拆分方案与对应验收', '每份方案和验收分别保留不超过上限的对应任务'))
    }
  }
  if (diagnostics.length > 0) return { ...finalizeFailure(diagnostics), limitExceeded: false }
  diagnostics.push(...parsedPlan.diagnostics, ...parsedChecklist.diagnostics)
  if (parsedPlan.tasks.length === 0) diagnostics.push(makeDiagnostic('plan', null, '任务块', '', '方案至少需要一个任务块'))
  if (parsedChecklist.tasks.length === 0) diagnostics.push(makeDiagnostic('checklist', null, '任务块', '', '验收至少需要一个任务块'))
  validateIds(parsedPlan.tasks, 'plan', diagnostics, '任务')
  validateIds(parsedChecklist.tasks, 'checklist', diagnostics, '任务')
  for (const task of parsedPlan.tasks) validateTaskShape(task, 'plan', true, diagnostics, options)
  for (const task of parsedChecklist.tasks) validateTaskShape(task, 'checklist', false, diagnostics, options)
  validatePlanRelations(parsedPlan.tasks, diagnostics, options)
  validateClosure(parsedPlan.closure, 'plan', true, parsedPlan.tasks, diagnostics, options)
  validateClosure(parsedChecklist.closure, 'checklist', false, parsedChecklist.tasks, diagnostics, options)
  validateCrossDocument(parsedPlan, parsedChecklist, diagnostics, options)
  validateGlobal(parsedChecklist.global, diagnostics)
  validateChecks(parsedChecklist, diagnostics, options)
  validateBackupBlock(parsedPlan, parsedChecklist, diagnostics, options)
  if (diagnostics.length > 0) return { ...finalizeFailure(diagnostics), limitExceeded: false }
  const summary = buildSummary(parsedPlan, parsedChecklist)
  const summaryText = formatSavePlanSummary(summary)
  summary.summaryCharCount = summaryText.length
  if (summaryText.length > SAVE_PLAN_LIMITS.maxSummaryChars) {
    diagnostics.push(makeDiagnostic('plan/checklist', null, '派遣摘要', summaryText.length, '确定性派遣摘要超过 ' + SAVE_PLAN_LIMITS.maxSummaryChars + ' 字符上限；请减少任务、检查或正文重复'))
    return { ...finalizeFailure(diagnostics), limitExceeded: true }
  }
  return { ok: true, summary, diagnostics: [], limitExceeded: false }
}

export { parseTaskDocument, CONTRACT_ERROR_PREFIX, pathIssue, parseDependencies, parseResources, parseCheckRefs }
