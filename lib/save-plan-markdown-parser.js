import { makeDiagnostic } from './save-plan-validation-diagnostics.js'

const TASK_HEADING_RE = /^\[任务([1-9]\d*)\][ \t]+(.+?)\s*$/
const TASK_CANDIDATE_RE = /^\[任务([^\]]*)\]/
const CHECK_HEADING_RE = /^\[检查([1-9]\d*)\][ \t]+(.+?)\s*$/
const CHECK_CANDIDATE_RE = /^\[检查([^\]]*)\]/
const CLOSURE_HEADING_RE = /^\[收尾\][ \t]*$/
const GLOBAL_HEADING_RE = /^\[全局验收\][ \t]*$/
const CLOSURE_CANDIDATE_RE = /^\[收尾/
const GLOBAL_CANDIDATE_RE = /^\[全局验收/
const BACKUP_HEADING_RE = /^\[备份文件\][ \t]*$/
const BACKUP_CANDIDATE_RE = /^\[备份文件/

const DISPATCH_PREFIX = '- 派遣说明：'
const REVIEW_PREFIX = '- 验收说明：'

const PLAN_FIELDS_BY_KIND = new Map([
  ['task', new Set(['mainFiles', 'relatedFiles', 'fileOperations', 'sourceEncodings', 'modificationPoints', 'modificationLocations', 'anchors', 'generationSources', 'generationCommands', 'generationOutputs', 'groups', 'dependencyFields', 'dependencyReasons', 'groupReasons', 'modifications', 'selfChecks', 'resources'])],
  ['closure', new Set(['closureFiles', 'fileOperations', 'sourceEncodings', 'modificationPoints', 'modificationLocations', 'anchors', 'generationSources', 'generationCommands', 'generationOutputs', 'closureDependencies', 'closureActions', 'selfChecks', 'resources'])],
  ['backup', new Set(['backupDirs', 'backupFiles'])],
])
const CHECKLIST_FIELDS_BY_KIND = new Map([
  ['task', new Set(['mainFiles', 'relatedFiles', 'fileOperations', 'acceptancePointRefs', 'acceptanceLocations', 'expectations', 'prohibitions', 'formalAcceptance'])],
  ['closure', new Set(['closureFiles', 'fileOperations', 'acceptancePointRefs', 'acceptanceLocations', 'expectations', 'prohibitions', 'formalAcceptance'])],
  ['backup', new Set(['backupDirs', 'backupFiles'])],
  ['check', new Set(['reviewGroups', 'evidenceModes', 'workdirs', 'checks', 'evidence', 'resources'])],
  ['global', new Set(['expectations', 'prohibitions', 'formalAcceptance'])],
])
const EMPTY_STRUCTURAL_FIELDS = new Set()

const FIELD_DEFINITIONS = Object.freeze([
  ['mainFiles', '主文件', '- 主文件：'],
  ['relatedFiles', '关联文件', '- 关联文件：'],
  ['fileOperations', '文件操作', '- 文件操作：'],
  ['sourceEncodings', '源编码', '- 源编码：'],
  ['modificationPoints', '修改点', '- 修改点：'],
  ['modificationLocations', '修改位置', '- 修改位置：'],
  ['anchors', '定位锚点', '- 定位锚点：'],
  ['generationSources', '生成来源', '- 生成来源：'],
  ['generationCommands', '生成命令', '- 生成命令：'],
  ['generationOutputs', '生成产物', '- 生成产物：'],
  ['acceptancePointRefs', '对应修改点', '- 对应修改点：'],
  ['acceptanceLocations', '验收定位', '- 验收定位：'],
  ['groups', '执行组', '- 执行组：'],
  ['dependencyFields', '依赖', '- 依赖：'],
  ['dependencyReasons', '依赖理由', '- 依赖理由：'],
  ['groupReasons', '分组理由', '- 分组理由：'],
  ['modifications', '修改', '- 修改：'],
  ['selfChecks', '自检', '- 自检：'],
  ['resources', '独占资源', '- 独占资源：'],
  ['expectations', '期望', '- 期望：'],
  ['prohibitions', '禁止', '- 禁止：'],
  ['formalAcceptance', '正式验收', '- 正式验收：'],
  ['closureFiles', '收尾文件', '- 收尾文件：'],
  ['backupDirs', '备份目录', '- 备份目录：'],
  ['backupFiles', '备份文件', '- 备份文件：'],
  ['closureDependencies', '收尾依赖', '- 收尾依赖：'],
  ['closureActions', '收尾动作', '- 收尾动作：'],
  ['reviewGroups', '验收组', '- 验收组：'],
  ['evidenceModes', '取证方式', '- 取证方式：'],
  ['workdirs', '工作目录', '- 工作目录：'],
  ['checks', '检查', '- 检查：'],
  ['evidence', '验收证据', '- 验收证据：']
])

// 只诊断紧邻合法长文本字段的顶格裸续行。
const CONTINUATION_FIELD_LABELS = new Set(['修改', '收尾动作', '检查', '期望', '禁止', '验收定位'])

function newFileRecord(path, role) {
  return { path, role, operations: [], sourceEncodings: [], points: [], currentPoint: null }
}

function newTask(id, title, line) {
  return {
    kind: 'task', id, title, line,
    mainFiles: [], relatedFiles: [], files: [], currentFile: null,
    groups: [], dependencyFields: [], dependencyReasons: [],
    groupReasons: [], modifications: [], selfChecks: [], resources: [], expectations: [],
    prohibitions: [], formalAcceptance: [], checkRefs: [], dependencies: [], resourceIds: [],
    fileOperations: [], sourceEncodings: [], modificationPoints: [], modificationLocations: [], anchors: [],
    generationSources: [], generationCommands: [], generationOutputs: [],
    acceptancePointRefs: [], acceptanceLocations: [],
    fileSet: new Set(), fileKeys: new Set()
  }
}

function newBackup(line) {
  return {
    kind: 'backup', line, backupDirs: [], backupFiles: [],
    fileSet: new Set(), fileKeys: new Set()
  }
}

function newClosure(line) {
  return {
    kind: 'closure', line, closureFiles: [], files: [], currentFile: null,
    closureDependencies: [], closureActions: [],
    selfChecks: [], resources: [], expectations: [], prohibitions: [], formalAcceptance: [],
    checkRefs: [], dependencies: [], resourceIds: [],
    fileOperations: [], sourceEncodings: [], modificationPoints: [], modificationLocations: [], anchors: [],
    generationSources: [], generationCommands: [], generationOutputs: [],
    acceptancePointRefs: [], acceptanceLocations: [],
    fileSet: new Set(), fileKeys: new Set()
  }
}


function newCheck(id, title, line) {
  return {
    kind: 'check', id, title, line, reviewGroups: [], evidenceModes: [], workdirs: [],
    checks: [], evidence: [], resources: [], resourceIds: [], checkRefs: [],
    coverageTasks: [], coverageClosure: false, coverageGlobal: false
  }
}

function newGlobal(line) {
  return { kind: 'global', line, expectations: [], prohibitions: [], formalAcceptance: [], checkRefs: [] }
}

function normalizeText(text) {
  return typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : ''
}

function fieldOf(line) {
  for (const [key, label, prefix] of FIELD_DEFINITIONS) {
    if (line.startsWith(prefix)) return { key, label, value: line.slice(prefix.length).trim() }
  }
  return null
}

const FILE_PATH_FIELD_KEYS = new Set(['mainFiles', 'relatedFiles', 'closureFiles'])
const POINT_FIELD_KEYS = new Set(['modificationLocations', 'anchors', 'generationSources', 'generationCommands', 'generationOutputs', 'acceptanceLocations'])

function headingCandidate(line) {
  const task = line.match(TASK_HEADING_RE)
  if (task !== null) return { kind: 'task', id: Number(task[1]), title: task[2].trim() }
  const check = line.match(CHECK_HEADING_RE)
  if (check !== null) return { kind: 'check', id: Number(check[1]), title: check[2].trim() }
  if (CLOSURE_HEADING_RE.test(line)) return { kind: 'closure' }
  if (GLOBAL_HEADING_RE.test(line)) return { kind: 'global' }
  if (TASK_CANDIDATE_RE.test(line)) return { kind: 'bad-task', value: line }
  if (CHECK_CANDIDATE_RE.test(line)) return { kind: 'bad-check', value: line }
  if (CLOSURE_CANDIDATE_RE.test(line)) return { kind: 'bad-closure', value: line }
  if (BACKUP_HEADING_RE.test(line)) return { kind: 'backup' }
  if (BACKUP_CANDIDATE_RE.test(line)) return { kind: 'bad-backup', value: line }
  if (GLOBAL_CANDIDATE_RE.test(line)) return { kind: 'bad-global', value: line }
  return null
}

function pushEmptyFieldDiagnostic(document, current, field) {
  if (field.value !== '') return
  const taskId = current.kind === 'task' ? current.id : null
  return makeDiagnostic(document, taskId, field.label, field.value, '结构字段不能为空', undefined, field.line, current)
}

const DOCUMENT_STAGE = Object.freeze({
  PREAMBLE: 0,
  TASKS: 1,
  CLOSURE: 2,
  CHECKS: 3,
  GLOBAL: 4,
})

function parseTaskDocument(text, document, options) {
  const isPlan = document === 'plan'
  const lines = normalizeText(text).split('\n')
  const tasks = []
  const checks = []
  const diagnostics = []
  const instructionEntries = []
  let closure = null
  let backup = null
  let global = null
  let current = null
  let stage = DOCUMENT_STAGE.PREAMBLE
  let fence = null
  // 续行诊断状态：最近一条被识别字段的 label 与行号（仅在字段分支同步，不影响循环语义）。
  let lastFieldLabel = ''
  let lastFieldLine = -1

  const flush = () => {
    if (current === null) return
    if (current.kind === 'task') tasks.push(current)
    else if (current.kind === 'check') checks.push(current)
    else if (current.kind === 'closure') closure = current
    else if (current.kind === 'global') global = current
    else if (current.kind === 'backup') backup = current
    current = null
  }

  const report = (field, value, message, line, owner, suggestion) => {
    const taskId = owner?.kind === 'task' ? owner.id : null
    diagnostics.push(makeDiagnostic(document, taskId, field, value, message, suggestion, line, owner))
  }

  const pushField = (owner, field) => {
    owner[field.key].push(field.value)
    if (owner.kind === 'check') {
      const fieldLines = owner.fieldLines ??= new Map()
      const found = fieldLines.get(field.key) ?? []
      found.push(field.line)
      fieldLines.set(field.key, found)
    }
    const emptyDiagnostic = options !== null && options !== undefined && options.skipEmptyLocation === true && field.key === 'modificationLocations' ? undefined : pushEmptyFieldDiagnostic(document, owner, field)
    if (emptyDiagnostic !== undefined) diagnostics.push(emptyDiagnostic)
  }

  const requireFile = (field) => {
    if (current.currentFile !== null) return current.currentFile
    report(field.label, field.value, '文件级字段必须紧跟在主文件、关联文件或收尾文件之后', field.line, current, '将该字段移到所属文件记录内')
    return null
  }

  const requirePoint = (field) => {
    const file = requireFile(field)
    if (file === null) return null
    if (file.currentPoint !== null) return file.currentPoint
    report(field.label, field.value, '定位字段必须先声明对应的修改点或验收对应修改点', field.line, current, '将该字段移到对应修改点内')
    return null
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const lineNumber = index + 1
    const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line)
    if (fence !== null) {
      if (marker !== null && marker[1][0] === fence[0] && marker[1].length >= fence.length && /^[ \t]*$/.test(marker[2])) fence = null
      continue
    }
    if (marker !== null && (marker[1][0] === '~' || !marker[2].includes(String.fromCharCode(96)))) {
      fence = marker[1]
      continue
    }
    if (line !== line.trimStart()) continue

    const instructionPrefix = isPlan ? DISPATCH_PREFIX : REVIEW_PREFIX
    if (line.startsWith(instructionPrefix)) {
      const value = line.slice(instructionPrefix.length).trim()
      const label = isPlan ? '派遣说明' : '验收说明'
      if (stage !== DOCUMENT_STAGE.PREAMBLE) report(label, value, label + '必须位于首个任务前', lineNumber, null, '将该说明移至卷首')
      instructionEntries.push({ value, line: index + 1 })
      if (value === '') report(label, value, label + '不能为空', lineNumber, null)
      continue
    }
    const wrongInstructionPrefix = isPlan ? REVIEW_PREFIX : DISPATCH_PREFIX
    if (line.startsWith(wrongInstructionPrefix)) {
      const value = line.slice(wrongInstructionPrefix.length).trim()
      const label = isPlan ? '验收说明' : '派遣说明'
      const message = isPlan ? '方案只能声明派遣说明，验收说明属于验收清单' : '验收清单只能声明验收说明，派遣说明属于方案'
      report(label, value, message, lineNumber, null, isPlan ? '将该说明移至验收清单或删除' : '将该说明移至方案或删除')
      continue
    }

    const heading = headingCandidate(line)
    if (heading !== null) {
      flush() // 候选标题先结束前一块，格式无效也不把后续字段归到前一块。
      const owner = { kind: heading.kind.replace(/^bad-/, ''), id: heading.id }
      const wrongHeading = (field, text, message, suggestion) => report(field, text, message, lineNumber, owner, suggestion)
      if (heading.kind === 'task') {
        if (stage > DOCUMENT_STAGE.TASKS) {
          wrongHeading('任务块', line, '数字任务必须位于收尾、检查和全局验收之前')
          continue
        }
        stage = DOCUMENT_STAGE.TASKS
        current = newTask(heading.id, heading.title, index + 1)
        continue
      }
      if (heading.kind === 'check') {
        if (isPlan) {
          wrongHeading('检查块', line, '方案不得包含检查定义', '将检查定义移到验收清单或删除')
          continue
        }
        if (stage < DOCUMENT_STAGE.TASKS || stage > DOCUMENT_STAGE.CHECKS) {
          wrongHeading('检查块', line, '检查定义必须位于数字任务和收尾之后、全局验收之前')
          continue
        }
        stage = DOCUMENT_STAGE.CHECKS
        current = newCheck(heading.id, heading.title, index + 1)
        continue
      }
      if (heading.kind === 'closure') {
        if (stage !== DOCUMENT_STAGE.TASKS || closure !== null) {
          wrongHeading('收尾块', line, '收尾必须至多一个且位于全部数字任务之后')
          continue
        }
        stage = DOCUMENT_STAGE.CLOSURE
        current = newClosure(index + 1)
        continue
      }
      if (heading.kind === 'backup') {
        if (stage !== DOCUMENT_STAGE.PREAMBLE || backup !== null) {
          wrongHeading('备份文件块', line, '备份文件块必须位于卷首说明之后与首个任务之前')
          continue
        }
        current = newBackup(index + 1)
        continue
      }
      if (heading.kind === 'bad-backup') {
        wrongHeading('备份文件块', line, '备份文件块必须严格写作“[备份文件]”')
        continue
      }
      if (heading.kind === 'global') {
        if (isPlan) {
          wrongHeading('全局验收块', line, '方案不得包含全局验收', '将全局验收移到验收清单或删除')
          continue
        }
        if (stage !== DOCUMENT_STAGE.CHECKS || global !== null) {
          wrongHeading('全局验收块', line, '全局验收必须至多一个且位于全部检查定义之后')
          continue
        }
        stage = DOCUMENT_STAGE.GLOBAL
        current = newGlobal(index + 1)
        continue
      }
      if (heading.kind === 'bad-task') {
        wrongHeading('任务块', line, '任务块必须是列首“[任务正整数] 标题”，标题不能为空')
        continue
      }
      if (heading.kind === 'bad-check') {
        wrongHeading('检查块', line, '检查块必须是列首“[检查正整数] 标题”，标题不能为空')
        continue
      }
      if (heading.kind === 'bad-closure') {
        wrongHeading('收尾块', line, '收尾块必须严格写作“[收尾]”')
        continue
      }
      if (heading.kind === 'bad-global') {
        wrongHeading('全局验收块', line, '全局验收块必须严格写作“[全局验收]”')
        continue
      }
    }

    const field = fieldOf(line)
    if (field === null) {
      // 顶格、围栏和标题已在上方处理；只在合法字段的下一行报裸续行。
      if (
        line !== ''
        && !line.startsWith('- ')
        && current !== null
        && lastFieldLine === lineNumber - 1
        && CONTINUATION_FIELD_LABELS.has(lastFieldLabel)
      ) {
        diagnostics.push(makeDiagnostic(
          document,
          current.kind === 'task' ? current.id : null,
          lastFieldLabel,
          line.slice(0, 240),
          '字段「' + lastFieldLabel + '」的第 ' + lineNumber + ' 行疑似续行未被解析',
          '合并到上一行，或留空行分隔说明',
          lineNumber,
          current
        ))
      }
      continue
    }
    field.line = lineNumber
    if (current === null) {
      report(field.label, field.value, '结构字段必须位于所属结构块内', lineNumber, null, '将该字段移到所属结构块或删除')
      continue
    }
    const allowed = (isPlan ? PLAN_FIELDS_BY_KIND : CHECKLIST_FIELDS_BY_KIND).get(current.kind) ?? EMPTY_STRUCTURAL_FIELDS
    if (!allowed.has(field.key)) {
      report(field.label, field.value, '字段出现在错误结构块或职责位置', lineNumber, current, '将该字段移到允许它的卷和区块；不适用则删除')
      continue
    }

    lastFieldLabel = field.label
    lastFieldLine = lineNumber
    if (FILE_PATH_FIELD_KEYS.has(field.key)) {
      pushField(current, field)
      const role = field.key === 'mainFiles' ? 'main' : field.key === 'relatedFiles' ? 'related' : 'closure'
      const file = newFileRecord(field.value, role)
      current.files.push(file)
      current.currentFile = file
      continue
    }
    if (field.key === 'fileOperations') {
      pushField(current, field)
      const file = requireFile(field)
      if (file !== null) file.operations.push(field.value)
      continue
    }
    if (field.key === 'sourceEncodings') {
      pushField(current, field)
      const file = requireFile(field)
      if (file !== null) file.sourceEncodings.push(field.value)
      continue
    }
    if (isPlan && field.key === 'modificationPoints') {
      pushField(current, field)
      const file = requireFile(field)
      if (file !== null) {
        const point = { id: field.value, locations: [], anchors: [], actions: [], sources: [], commands: [], outputs: [] }
        file.points.push(point)
        file.currentPoint = point
      }
      continue
    }
    if (!isPlan && field.key === 'acceptancePointRefs') {
      pushField(current, field)
      const file = requireFile(field)
      if (file !== null) {
        const point = { id: field.value, locations: [], expectations: [] }
        file.points.push(point)
        file.currentPoint = point
      }
      continue
    }
    if (POINT_FIELD_KEYS.has(field.key)) {
      pushField(current, field)
      const point = requirePoint(field)
      if (point !== null) {
        if (field.key === 'modificationLocations' || field.key === 'acceptanceLocations') point.locations.push(field.value)
        else if (field.key === 'anchors') point.anchors.push(field.value)
        else if (field.key === 'generationSources') point.sources.push(field.value)
        else if (field.key === 'generationCommands') point.commands.push(field.value)
        else if (field.key === 'generationOutputs') point.outputs.push(field.value)
      }
      continue
    }
    if (field.key === 'modifications') {
      pushField(current, field)
      const point = requirePoint(field)
      if (point !== null) point.actions.push(field.value)
      continue
    }
    if (field.key === 'closureActions') {
      pushField(current, field)
      if (current.kind === 'closure' && current.currentFile !== null) {
        const point = requirePoint(field)
        if (point !== null) point.actions.push(field.value)
      }
      continue
    }
    if (field.key === 'expectations') {
      pushField(current, field)
      if (!isPlan && (current.kind === 'task' || current.kind === 'closure') && current.currentFile !== null) {
        const point = requirePoint(field)
        if (point !== null) point.expectations.push(field.value)
      }
      continue
    }
    pushField(current, field)
  }
  flush()

  const instruction = instructionEntries.length === 1 ? instructionEntries[0].value : null
  const instructionLabel = isPlan ? '派遣说明' : '验收说明'
  if (instructionEntries.length === 0) diagnostics.push(makeDiagnostic(document, null, instructionLabel, '', '卷首必须声明且只声明一次说明'))
  if (instructionEntries.length > 1) report(instructionLabel, instructionEntries.map((item) => item.value).join('、'), instructionLabel + '不得重复', instructionEntries[1].line, null, '卷首只保留一条说明')

  return { document, isPlan, instruction, tasks, closure, backup, checks, global, diagnostics }
}

export { parseTaskDocument }
