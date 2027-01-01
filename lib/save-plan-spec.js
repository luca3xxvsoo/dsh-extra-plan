// save_plan 结构化 spec：参数 schema（specToolParameters）与语义规范化（normalizeSpec）。
// 纯函数模块：不读盘、不渲染、不导入 fs；所有违规以「spec 结构路径：说明」诊断字符串返回，
// 同时给保存与复验区分：无可用输入直接拒绝，有内容的结构错误保留原 spec。
// 派生口径：Task.id=下标+1；File.role=files[0] 为 main、其余 related；Point.id=文件内 M{下标+1}；
// Task.group 缺省分配独立执行组；dependsOn 空=无依赖。
import { PROBE_LIMITS, SAVE_PLAN_LIMITS, SAVE_PLAN_SPEC_LIMITS, sanitizeTaskName } from './save-contract.js'
import {
  DUPLICATE_CHECK_MESSAGE,
  EMPTY_FILE_MARKER,
  GROUP_RE,
  REVIEW_GROUP_RE,
  canonicalEncodingOf,
  isAcceptancePlaceholder,
  isPlaceholderAnchor,
  parseAnchorRange,
  parseLocation,
  parseResources,
  pathKey,
  referencePathIssue,
  workdirIssue,
  workdirKey,
} from './save-plan-shared-checks.js'

export { SAVE_PLAN_SPEC_LIMITS }

const OPERATIONS = Object.freeze(['modify', 'create', 'delete', 'generate'])
export const OPERATION_LABELS = Object.freeze({ modify: '修改', create: '新建', delete: '删除', generate: '生成' })
const EVIDENCE_MODES = Object.freeze(['只读复核', '执行取证'])
const ROLES = Object.freeze(['main', 'related'])
// 空文件标记与 G/R 组名正则由共享检查模块唯一持有，避免与文件级校验两处漂移。
// 代码侧 checkIdPattern 与 SAVE_PLAN_SPEC_LIMITS.maxCheckIdLen 同源（^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$）。
const CHECK_ID_PATTERN = '^[A-Za-z0-9][A-Za-z0-9_-]{0,' + (SAVE_PLAN_SPEC_LIMITS.maxCheckIdLen - 1) + '}$'
const CHECK_ID_RE = new RegExp(CHECK_ID_PATTERN)

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

// 字符串数组：非字符串条目与空串都报诊断（不静默吞掉用户输入）。
function textList(value, path, report) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) {
    report(path, '必须是字符串数组')
    return []
  }
  const out = []
  for (let index = 0; index < value.length; index += 1) {
    if (typeof value[index] !== 'string') {
      report(path + '[' + index + ']', '必须是字符串')
      continue
    }
    const text = value[index].trim()
    if (text === '') {
      report(path + '[' + index + ']', '不能为空')
      continue
    }
    out.push(text)
  }
  return out
}

// 通用成环检测：返回环上的节点序列（首尾同点），无环返回 null。
function findCycle(nodes, edgesOf) {
  const nodeSet = new Set(nodes)
  const state = new Map()
  const stack = []
  let found = null
  const visit = (node) => {
    if (found !== null) return
    state.set(node, 1)
    stack.push(node)
    for (const next of edgesOf(node)) {
      if (!nodeSet.has(next)) continue
      const status = state.get(next)
      if (status === 1) {
        found = stack.slice(stack.indexOf(next)).concat(next)
        return
      }
      if (status === undefined) {
        visit(next)
        if (found !== null) return
      }
    }
    stack.pop()
    state.set(node, 2)
  }
  for (const node of nodes) {
    if (found === null && state.get(node) === undefined) visit(node)
  }
  return found
}

// ---------- 参数 schema：只用宿主白名单关键字（type/properties/required/items/enum/additionalProperties） ----------
const acceptanceSchema = {
  type: 'object',
  description: '验收定位与至少一条客观期望；不写旧行号或占位',
  properties: {
    location: { type: 'string', description: '验收定位：修改后的符号、结构/行为或存在性条件' },
    expectations: { type: 'array', items: { type: 'string' }, description: '至少一条客观可验证的期望' },
  },
  required: ['location', 'expectations'],
  additionalProperties: false,
}

const pointSchema = {
  type: 'object',
  description: 'modify 非空文件的每个修改点都必须填写首行原文 anchor 与起止两端的 range；确实为空的文件填「空文件」作为 anchor，省略 range；其余操作禁填；非空文件的位置按范围首行核对后回填为 L起-止',
  properties: {
    action: { type: 'string', description: '单行具体动作；删除须说明整文件、理由与引用清理' },
    anchor: { type: 'string', description: '仅 modify：从修改范围首行复制一段原文作为锚点，不得改写或整理格式，插件只核对范围首行；空文件填"空文件"且不填 range' },
    range: { type: 'string', description: '仅 modify：修改范围必填，必须写成起止两端（段写 L41-43，单行写 L41-41，止端不带 L）；空文件不填' },
    generationSources: { type: 'array', items: { type: 'string' }, description: '仅 generate：现有来源文件（工作区相对路径或本机明确绝对路径，至少一个）' },
    generationCommand: { type: 'string', description: '仅 generate：一条单行命令' },
    generationOutputs: { type: 'array', items: { type: 'string' }, description: '仅 generate：可选的产物说明' },
    acceptance: acceptanceSchema,
  },
  required: ['action', 'acceptance'],
  additionalProperties: false,
}

const fileSchema = {
  type: 'object',
  description: 'files[0] 主文件，其余关联；每文件至少一个修改点',
  properties: {
    path: { type: 'string', description: '工作区相对路径或本机明确绝对路径，不拼行号' },
    operation: { type: 'string', enum: OPERATIONS.slice(), description: '修改/新建/删除/生成' },
    encoding: { type: 'string', description: '仅 modify 必填：源文件编码标签（运行时支持的 TextDecoder 标签，如 utf-8、utf-16le、gb18030）' },
    points: { type: 'array', items: pointSchema, description: 'modify 可多个点；其余操作恰一个点' },
  },
  required: ['path', 'operation', 'points'],
  additionalProperties: false,
}

const taskSchema = {
  type: 'object',
  properties: {
    title: { type: 'string', description: '任务标题（非空）' },
    group: { type: 'string', description: '执行组（G1、G2…）；省略分配独立组' },
    dependsOn: { type: 'array', items: { type: 'number' }, description: '依赖的任务编号，从 1 开始；不重复、不成环' },
    dependencyReason: { type: 'string', description: 'dependsOn 非空时必填：实现先后说明（不得为“无”）' },
    selfChecks: { type: 'array', items: { type: 'string' }, description: '至少一条有限自检动作' },
    files: { type: 'array', items: fileSchema, description: '至少一个文件' },
    expectations: { type: 'array', items: { type: 'string' }, description: '任务级期望，验收侧每任务至少一条非空，不能只靠点级；点级写 point.acceptance.expectations。缺失可用 edit_plan_draft 按 jsonPath 补写，无需重跑 save_plan' },
    prohibitions: { type: 'array', items: { type: 'string' }, description: '验收侧禁止边界（至少一条）' },
    formalAcceptance: { type: 'array', items: { type: 'string' }, description: '检查 id（至少一个）' },
    resources: { type: 'string', description: '独占资源稳定标识；同资源的任务必须同组' },
  },
  required: ['title', 'selfChecks', 'files', 'prohibitions', 'formalAcceptance'],
  additionalProperties: false,
}

const groupSchema = {
  type: 'object',
  description: '执行组理由表：多任务组或含关联文件的组必须给出非“无”理由',
  properties: {
    id: { type: 'string' },
    reason: { type: 'string' },
  },
  required: ['id'],
  additionalProperties: false,
}

const closureSchema = {
  type: 'object',
  description: '可选收尾：方案侧动作/自检，验收侧期望/禁止/正式验收',
  properties: {
    files: { type: 'array', items: fileSchema, description: '收尾文件；不得与任务文件重叠' },
    actions: { type: 'array', items: { type: 'string' }, description: '至少一条收尾动作' },
    selfChecks: { type: 'array', items: { type: 'string' }, description: '至少一条收尾自检' },
    expectations: { type: 'array', items: { type: 'string' }, description: '验收侧：至少一条期望' },
    prohibitions: { type: 'array', items: { type: 'string' }, description: '验收侧：至少一条禁止' },
    formalAcceptance: { type: 'array', items: { type: 'string' }, description: '检查 id（至少一个）' },
    resources: { type: 'string', description: '收尾独占资源标识' },
  },
  required: ['actions', 'selfChecks', 'expectations', 'prohibitions', 'formalAcceptance'],
  additionalProperties: false,
}

const globalAcceptanceSchema = {
  type: 'object',
  description: '可选全局验收：期望、禁止与正式验收引用',
  properties: {
    expectations: { type: 'array', items: { type: 'string' }, description: '至少一条期望' },
    prohibitions: { type: 'array', items: { type: 'string' }, description: '至少一条禁止' },
    formalAcceptance: { type: 'array', items: { type: 'string' }, description: '检查 id（至少一个）' },
  },
  required: ['expectations', 'prohibitions', 'formalAcceptance'],
  additionalProperties: false,
}

const checkSchema = {
  type: 'object',
  properties: {
    id: { type: 'string', description: '检查 id：字母或数字开头，最长 ' + SAVE_PLAN_SPEC_LIMITS.maxCheckIdLen + ' 字' },
    title: { type: 'string', description: '检查标题（非空）' },
    reviewGroup: { type: 'string', description: '验收组（R1、R2…）' },
    evidenceMode: { type: 'string', enum: EVIDENCE_MODES.slice(), description: '只读复核 或 执行取证' },
    workdir: { type: 'string', description: '工作目录：.、工作区相对目录或本机明确绝对目录' },
    checks: { type: 'array', items: { type: 'string' }, description: '至少一条检查动作' },
    evidence: { type: 'array', items: { type: 'string' }, description: '至少一条验收证据' },
    resources: { type: 'string', description: '独占资源稳定标识；同资源的检查必须同验收组' },
  },
  required: ['id', 'title', 'reviewGroup', 'evidenceMode', 'workdir', 'checks', 'evidence'],
  additionalProperties: false,
}

const specSchema = {
  description: '方案与验收的结构化 spec',
  type: 'object',
  properties: {
    dispatchNote: { type: 'string', description: '派遣说明；引用探查报告写「【探查者已核实】证据来源：路径」，含空格路径用单反引号' },
    reviewNote: { type: 'string', description: '验收卷首验收说明（单行）' },
    tasks: { type: 'array', items: taskSchema, description: '1 至 ' + SAVE_PLAN_LIMITS.maxTasks + ' 个任务' },
    groups: { type: 'array', items: groupSchema },
    closure: closureSchema,
    globalAcceptance: globalAcceptanceSchema,
    checks: { type: 'array', items: checkSchema, description: '至少一个检查' },
    backupFolder: { type: 'string', description: '备份文件夹名：含 modify/delete 时必填；转正时追加 14 位时间戳；仅允许字母、数字、下划线、连字符、汉字，最长 ' + SAVE_PLAN_SPEC_LIMITS.maxBackupFolderNameLen + ' 字' },
  },
  required: ['dispatchNote', 'reviewNote', 'tasks', 'checks'],
  additionalProperties: false,
}

// 每层 additionalProperties 均为 false；不使用 pattern/minItems/maxItems/minLength/maxLength/oneOf。
export const specToolParameters = Object.freeze({
  type: 'object',
  properties: {
    spec: specSchema,
    taskName: { type: 'string', description: '任务短名，最多 ' + PROBE_LIMITS.maxTaskNameLen + ' 字，不填路径' },
  },
  required: ['spec'],
  additionalProperties: false,
})

function normalizePoint(raw, operation, pointPath, report) {
  const point = {
    id: '',
    action: textOf(raw.action),
    anchor: textOf(raw.anchor),
    range: textOf(raw.range),
    location: '',
    generationSources: [],
    generationCommand: '',
    generationOutputs: [],
    acceptance: { location: '', expectations: [] },
  }
  if (point.action === '') report(pointPath + '.action', '修改动作不能为空（单行）')
  if (operation === 'create' || operation === 'delete' || operation === 'generate') {
    const label = OPERATION_LABELS[operation]
    if (point.anchor !== '') report(pointPath + '.anchor', label + '操作不得填写定位锚点', 'spec', undefined, { type: 'pointSyntax', point, field: 'anchor', reason: 'operation-not-allowed' })
    if (point.range !== '') report(pointPath + '.range', label + '操作不得填写行号范围', 'spec', undefined, { type: 'pointSyntax', point, field: 'range', reason: 'operation-not-allowed' })
    point.anchor = ''
    point.range = ''
  } else if (operation === 'modify') {
    if (point.anchor === '') report(pointPath + '.anchor', 'modify 操作必须填写定位锚点（anchor）', 'spec', undefined, { type: 'pointSyntax', point, field: 'anchor', reason: 'missing' })
    else if (point.anchor !== EMPTY_FILE_MARKER && /[\r\n]/.test(point.anchor)) report(pointPath + '.anchor', '定位锚点必须是单行原文', 'spec', undefined, { type: 'pointSyntax', point, field: 'anchor', reason: 'multiline' })
    const emptyFileExempt = point.anchor === EMPTY_FILE_MARKER
    const range = point.range === '' ? null : parseAnchorRange(point.range)
    if (!emptyFileExempt && point.range === '') {
      report(pointPath + '.range', 'modify 操作必须填写修改范围（range），如 L41-43 或 L41-41', 'spec', undefined, { type: 'pointSyntax', point, field: 'range', reason: 'missing' })
    } else if (point.range !== '' && range === null) {
      report(pointPath + '.range', '行号范围必须写成起止两端，如 L41-43 或 L41-41', 'spec', undefined, { type: 'pointSyntax', point, field: 'range', reason: 'invalid' })
    } else if (!emptyFileExempt && range !== null) {
      if (!point.range.includes('-')) {
        report(pointPath + '.range', '修改范围必须写成起止两端，如 L41-43 或 L41-41', 'spec', undefined, { type: 'pointSyntax', point, field: 'range', reason: 'single-end' })
      } else if (range.end - range.start + 1 > SAVE_PLAN_LIMITS.maxModificationSpan) {
        report(pointPath + '.range', '单个修改点跨度不得超过 ' + SAVE_PLAN_LIMITS.maxModificationSpan + ' 行，请拆成多个 M 点', 'spec', undefined, { type: 'pointSyntax', point, field: 'range', reason: 'span' })
      }
    }
    if (point.anchor === EMPTY_FILE_MARKER) point.location = EMPTY_FILE_MARKER
  }
  if (operation === 'generate') {
    point.generationSources = textList(raw.generationSources, pointPath + '.generationSources', report)
    point.generationCommand = textOf(raw.generationCommand)
    point.generationOutputs = textList(raw.generationOutputs, pointPath + '.generationOutputs', report)
    if (point.generationSources.length === 0) report(pointPath + '.generationSources', '生成操作必须列出至少一个现有来源文件')
    if (point.generationCommand === '' || /[\r\n]/.test(point.generationCommand)) report(pointPath + '.generationCommand', '填写一条单行生成命令')
  } else if (raw.generationSources !== undefined || raw.generationCommand !== undefined || raw.generationOutputs !== undefined) {
    report(pointPath + '.generationSources', '只有 generate 操作可以填写生成来源/生成命令/生成产物')
  }
  if (!isPlainObject(raw.acceptance)) {
    report(pointPath + '.acceptance', '必须是对象（至少含 location 与 expectations）')
  } else {
    point.acceptance.location = textOf(raw.acceptance.location)
    point.acceptance.expectations = textList(raw.acceptance.expectations, pointPath + '.acceptance.expectations', report)
    if (point.acceptance.location === '') report(pointPath + '.acceptance.location', '验收定位不能为空')
    if (point.acceptance.expectations.length === 0) report(pointPath + '.acceptance.expectations', '每个验收点至少需要一条客观期望')
  }
  return point
}

function normalizeFile(raw, role, filePath, report) {
  const file = { path: '', role, operation: '', encoding: '', points: [] }
  if (!isPlainObject(raw)) {
    report(filePath, '必须是对象')
    return file
  }
  file.path = textOf(raw.path)
  if (file.path === '') report(filePath + '.path', '文件路径不能为空', 'spec', undefined, { type: 'pathLexical', file, issue: '文件路径不能为空' })
  file.operation = textOf(raw.operation)
  if (!OPERATIONS.includes(file.operation)) report(filePath + '.operation', '文件操作只能是 modify/create/delete/generate 之一')
  if (file.operation === 'modify') {
    const encoding = textOf(raw.encoding)
    if (encoding === '') report(filePath + '.encoding', '修改操作必须填写 encoding')
    else {
      const canonicalEncoding = canonicalEncodingOf(encoding)
      if (canonicalEncoding === null) report(filePath + '.encoding', '不支持的编码标签')
      else file.encoding = canonicalEncoding
    }
  } else if (raw.encoding !== undefined) {
    report(filePath + '.encoding', '只有修改操作可以填写 encoding')
  }
  const rawPoints = raw.points
  if (!Array.isArray(rawPoints) || rawPoints.length === 0) {
    report(filePath + '.points', '每个文件至少需要一个修改点')
  } else {
    if (file.operation !== 'modify' && OPERATIONS.includes(file.operation) && rawPoints.length !== 1) {
      report(filePath + '.points', OPERATION_LABELS[file.operation] + '操作每个文件必须恰有一个修改点（收到 ' + rawPoints.length + ' 个）')
    }
    for (let index = 0; index < rawPoints.length; index += 1) {
      const pointPath = filePath + '.points[' + index + ']'
      if (!isPlainObject(rawPoints[index])) {
        report(pointPath, '必须是对象')
        continue
      }
      const point = normalizePoint(rawPoints[index], file.operation, pointPath, report)
      point.id = 'M' + (index + 1)
      file.points.push(point)
    }
  }
  return file
}

function normalizeFiles(rawFiles, ownerPath, report, isClosure) {
  const files = []
  if (rawFiles === undefined || rawFiles === null) return files
  if (!Array.isArray(rawFiles)) {
    report(ownerPath + '.files', '必须是文件数组')
    return files
  }
  for (let index = 0; index < rawFiles.length; index += 1) {
    const filePath = ownerPath + '.files[' + index + ']'
    const role = isClosure === true ? 'closure' : index === 0 ? ROLES[0] : ROLES[1]
    files.push(normalizeFile(rawFiles[index], role, filePath, report))
  }
  return files
}

// 仅格式器读取；公开诊断数组仍逐项保存原始字符串。
const unknownSpecDiagnostics = new WeakMap()
// 规范化失败事实与 diagnostics 同源旁路保存，不进入公开 model；键为 model 对象。
const specFailureFacts = new WeakMap()
const EMPTY_SPEC_FAILURE_FACTS = { records: [], duplicateRecords: [] }

export function unknownSpecDiagnosticOf(diagnostics, index) {
  return unknownSpecDiagnostics.get(diagnostics)?.get(index)
}

// 结构化失败事实读取：按模型文件记录序号列出规范层词法/语法事实与重复 pathKey 记录对。
export function specFailureFactsOf(model) {
  return specFailureFacts.get(model) ?? EMPTY_SPEC_FAILURE_FACTS
}

// 把规范化过程中的对象引用事实落成序号事实；记录序号与 modelFileEntries 的任务/收尾遍历顺序一致。
function finalizeSpecFailureFacts(model, rawFacts) {
  const recordOrdinals = new WeakMap()
  const pointRefs = new WeakMap()
  let ordinal = 0
  const registerFile = (file) => {
    recordOrdinals.set(file, ordinal)
    const points = Array.isArray(file.points) ? file.points : []
    for (let pointIndex = 0; pointIndex < points.length; pointIndex += 1) {
      const point = points[pointIndex]
      if (point !== null && typeof point === 'object') pointRefs.set(point, { record: ordinal, pointId: String(point.id || ''), pointIndex })
    }
    ordinal += 1
  }
  for (const task of model.tasks) for (const file of task.files) registerFile(file)
  if (model.closure !== null && model.closure !== undefined) for (const file of model.closure.files) registerFile(file)
  const records = []
  for (let index = 0; index < ordinal; index += 1) records.push({ ordinal: index, pathLexical: null, pointSyntax: [], generationSources: [] })
  const duplicateRecords = []
  for (const fact of rawFacts) {
    if (fact.type === 'pathLexical') {
      const record = records[recordOrdinals.get(fact.file)]
      if (record !== undefined) record.pathLexical = fact.issue
      continue
    }
    if (fact.type === 'duplicatePath') {
      const owner = recordOrdinals.get(fact.owner)
      const duplicate = recordOrdinals.get(fact.duplicate)
      if (owner !== undefined && duplicate !== undefined) duplicateRecords.push({ owner, duplicate, relation: fact.relation })
      continue
    }
    const ref = pointRefs.get(fact.point)
    const record = ref === undefined ? undefined : records[ref.record]
    if (record === undefined) continue
    if (fact.type === 'pointSyntax') {
      record.pointSyntax.push({ pointId: ref.pointId, pointIndex: ref.pointIndex, field: fact.field, reason: fact.reason })
    } else if (fact.type === 'generationSource') {
      const entry = { pointId: ref.pointId, pointIndex: ref.pointIndex, sourceIndex: fact.sourceIndex, kind: fact.sourceKind }
      if (fact.issue !== undefined) entry.issue = fact.issue
      record.generationSources.push(entry)
    }
  }
  return { records, duplicateRecords }
}

// 同一文件内多个修改点的区间两两比较；只检查 modify，空文件例外与 range 不可解析的点跳过。
function reportModificationRangeOverlaps(files, ownerPath, report) {
  const maxPairsPerFile = 10
  for (let fileIndex = 0; fileIndex < files.length; fileIndex += 1) {
    const file = files[fileIndex]
    if (file.operation !== 'modify') continue
    const pointsPath = ownerPath + '.files[' + fileIndex + '].points'
    const parsed = []
    for (const point of file.points) {
      if (point.anchor === EMPTY_FILE_MARKER) continue
      const range = parseAnchorRange(point.range)
      if (range === null) continue
      parsed.push({ point, start: range.start, end: range.end })
    }
    let reported = 0
    scanPairs:
    for (let laterIndex = 1; laterIndex < parsed.length; laterIndex += 1) {
      const later = parsed[laterIndex]
      for (let earlierIndex = 0; earlierIndex < laterIndex; earlierIndex += 1) {
        const earlier = parsed[earlierIndex]
        if (earlier.start > later.end || later.start > earlier.end) continue
        if (reported === maxPairsPerFile) {
          report(pointsPath, '同一文件内修改点区间的其余重叠已省略（仅列前 ' + maxPairsPerFile + ' 对）')
          break scanPairs
        }
        // M 编号来自原始 spec 下标，不受跳过无效点影响。
        const originalIndex = Number(later.point.id.slice(1)) - 1
        const overlapLine = Math.max(earlier.start, later.start)
        report(pointsPath + '[' + originalIndex + '].range', '同一文件内修改点区间不得重叠：' + earlier.point.id + ' 与 ' + later.point.id + ' 都覆盖 L' + overlapLine)
        reported += 1
      }
    }
  }
}

export function normalizeSpec(spec) {
  const diagnostics = []
  const rawFailureFacts = []
  const report = (path, message, kind = 'spec', unknownField, failure) => {
    if (unknownField !== undefined) {
      let details = unknownSpecDiagnostics.get(diagnostics)
      if (details === undefined) {
        details = new Map()
        unknownSpecDiagnostics.set(diagnostics, details)
      }
      details.set(diagnostics.length, { ...unknownField, message })
    }
    diagnostics.push(path + '：' + message)
    if (failure !== undefined && failure !== null) rawFailureFacts.push(failure)
    model.draftKind = kind
  }
  const model = {
    diagnostics,
    draftKind: null,
    dispatchNote: '',
    reviewNote: '',
    tasks: [],
    groups: [],
    closure: null,
    globalAcceptance: null,
    checks: [],
    checkTable: new Map(),
    backup: null,
  }
  if (!isPlainObject(spec)) {
    report('spec', '必须是对象（收到 ' + (Array.isArray(spec) ? 'array' : typeof spec) + '）', 'reject')
    return model
  }
  if (Object.keys(spec).length === 0) {
    report('spec', '没有可保留的字段，请提交有效内容', 'reject')
    return model
  }
  if (Array.isArray(spec.tasks) && spec.tasks.length > SAVE_PLAN_LIMITS.maxTasks) {
    report('spec.tasks', '最多 ' + SAVE_PLAN_LIMITS.maxTasks + ' 个任务，请拆分方案')
    return model
  }
  // 文件内 spec 不经宿主 schema：用同一棵树确认键和类型，避免可选字段的错型被规范化丢弃。
  // 缺失必填及合法值域仍由下方的语义检查处理。
  function checkShape(value, schema, path) {
    if (value === undefined) return
    const matches = schema.type === 'object' ? isPlainObject(value)
      : schema.type === 'array' ? Array.isArray(value) : typeof value === schema.type
    if (!matches) {
      report(path, '值类型必须是 ' + schema.type)
      return
    }
    if (Array.isArray(value)) {
      if (schema.items === undefined) return
      for (let index = 0; index < value.length; index += 1) {
        checkShape(value[index], schema.items, path + '[' + index + ']')
      }
      return
    }
    if (!isPlainObject(value)) return
    const properties = schema.properties
    if (!isPlainObject(properties)) return
    for (const key of Object.keys(value)) {
      if (!Object.prototype.hasOwnProperty.call(properties, key)) {
        report(path + '.' + key, '未声明字段，删除或改名后重提', 'spec', { parent: path, field: key })
        continue
      }
      checkShape(value[key], properties[key], path + '.' + key)
    }
  }
  checkShape(spec, specSchema, 'spec')
  model.dispatchNote = textOf(spec.dispatchNote)
  model.reviewNote = textOf(spec.reviewNote)
  if (model.dispatchNote === '') report('spec.dispatchNote', '方案卷首派遣说明不能为空')
  if (model.reviewNote === '') report('spec.reviewNote', '验收卷首验收说明不能为空')

  // 检查表先行：任务/收尾/全局的正式验收按 spec 检查 id 引用，渲染序号=数组下标+1。
  const rawChecks = spec.checks
  if (!Array.isArray(rawChecks) || rawChecks.length === 0) report('spec.checks', '至少需要一个检查定义')
  const seenCheckIds = new Set()
  const rawCheckList = Array.isArray(rawChecks) ? rawChecks : []
  for (let index = 0; index < rawCheckList.length; index += 1) {
    const path = 'spec.checks[' + index + ']'
    const raw = rawCheckList[index]
    if (!isPlainObject(raw)) {
      report(path, '必须是对象')
      continue
    }
    const specId = textOf(raw.id)
    let usableId = ''
    if (specId === '') report(path + '.id', '检查 id 不能为空')
    else if (!CHECK_ID_RE.test(specId)) report(path + '.id', '检查 id 必须匹配 ' + CHECK_ID_PATTERN + '（最长 ' + SAVE_PLAN_SPEC_LIMITS.maxCheckIdLen + ' 字）')
    else if (seenCheckIds.has(specId)) report(path + '.id', '检查 id 重复：' + specId)
    else {
      seenCheckIds.add(specId)
      usableId = specId
    }
    const check = {
      id: 0,
      specId: usableId,
      label: '',
      title: textOf(raw.title),
      reviewGroup: textOf(raw.reviewGroup),
      evidenceMode: textOf(raw.evidenceMode),
      workdir: textOf(raw.workdir),
      checks: textList(raw.checks, path + '.checks', report),
      evidence: textList(raw.evidence, path + '.evidence', report),
      resources: textOf(raw.resources),
    }
    if (check.title === '') report(path + '.title', '检查标题不能为空')
    if (!REVIEW_GROUP_RE.test(check.reviewGroup)) report(path + '.reviewGroup', '验收组必须匹配 R1、R2 等正整数组名')
    if (!EVIDENCE_MODES.includes(check.evidenceMode)) report(path + '.evidenceMode', '取证方式只能是 只读复核 或 执行取证')
    if (check.workdir === '') report(path + '.workdir', '工作目录不能为空')
    if (check.checks.length === 0) report(path + '.checks', '每个检查至少需要一条检查动作')
    if (check.evidence.length === 0) report(path + '.evidence', '每个检查至少需要一条验收证据')
    model.checks.push(check)
  }
  model.checks.forEach((check, index) => {
    check.id = index + 1
    check.label = '[检查' + (index + 1) + ']'
    if (check.specId !== '') model.checkTable.set(check.specId, { id: check.id, label: check.label })
  })

  // 执行组理由表：只在 spec.groups 声明，任务侧只引用组名，避免同一组多写不同理由。
  const declaredGroups = []
  if (spec.groups !== undefined && spec.groups !== null) {
    if (!Array.isArray(spec.groups)) report('spec.groups', '必须是数组')
    else {
      for (let index = 0; index < spec.groups.length; index += 1) {
        const path = 'spec.groups[' + index + ']'
        const raw = spec.groups[index]
        if (!isPlainObject(raw)) {
          report(path, '必须是对象')
          continue
        }
        const id = textOf(raw.id)
        if (!GROUP_RE.test(id)) report(path + '.id', '执行组必须匹配 G1、G2 等正整数组名')
        else if (declaredGroups.some((item) => item.id === id)) report(path + '.id', '执行组重复：' + id)
        else declaredGroups.push({ id, reason: textOf(raw.reason), index })
      }
    }
  }

  const referenced = new Map()
  const resolveAcceptanceRefs = (value, path, ownerKind) => {
    const result = { ids: [], labels: [] }
    if (value === undefined || value === null) {
      report(path, '正式验收至少需要引用一个检查 id')
      return result
    }
    if (!Array.isArray(value) || value.length === 0) {
      report(path, '正式验收必须是非空的检查 id 数组')
      return result
    }
    for (let index = 0; index < value.length; index += 1) {
      const id = textOf(value[index])
      if (id === '') {
        report(path + '[' + index + ']', '检查 id 不能为空')
        continue
      }
      if (result.ids.includes(id)) {
        report(path + '[' + index + ']', '正式验收引用重复：' + id)
        continue
      }
      const entry = model.checkTable.get(id)
      if (entry === undefined) {
        report(path + '[' + index + ']', '正式验收引用的检查不存在：' + id)
        continue
      }
      result.ids.push(id)
      result.labels.push(entry.label)
      if (!referenced.has(id)) referenced.set(id, new Set())
      referenced.get(id).add(ownerKind)
    }
    return result
  }

  const rawTasks = spec.tasks
  if (!Array.isArray(rawTasks) || rawTasks.length === 0) report('spec.tasks', '至少需要一个任务')
  const rawTaskList = Array.isArray(rawTasks) ? rawTasks : []
  const explicitGroups = new Set(rawTaskList.filter(isPlainObject).map((task) => textOf(task.group)))
  let nextGroup = rawTaskList.length + 1
  for (let index = 0; index < rawTaskList.length; index += 1) {
    const path = 'spec.tasks[' + index + ']'
    const raw = rawTaskList[index]
    const id = index + 1
    if (!isPlainObject(raw)) {
      report(path, '必须是对象')
      continue
    }
    let group = textOf(raw.group)
    if (group === '') {
      group = 'G' + id
      if (explicitGroups.has(group)) {
        do { group = 'G' + nextGroup++ } while (explicitGroups.has(group))
      }
    }
    const task = {
      id,
      title: textOf(raw.title),
      group,
      groupReason: '无',
      dependsOn: [],
      dependencyReason: '',
      selfChecks: [],
      resources: textOf(raw.resources),
      expectations: [],
      prohibitions: [],
      formalAcceptance: { ids: [], labels: [] },
      files: [],
    }
    if (task.title === '') report(path + '.title', '任务标题不能为空')
    if (!GROUP_RE.test(task.group)) report(path + '.group', '执行组必须匹配 G1、G2 等正整数组名')
    if (raw.dependsOn !== undefined && raw.dependsOn !== null) {
      if (!Array.isArray(raw.dependsOn)) report(path + '.dependsOn', '必须是任务 id 数组')
      else {
        const seenDependencies = new Set()
        for (let depIndex = 0; depIndex < raw.dependsOn.length; depIndex += 1) {
          const dep = raw.dependsOn[depIndex]
          if (!Number.isInteger(dep) || dep < 1) {
            report(path + '.dependsOn[' + depIndex + ']', '必须是正整数任务 id')
            continue
          }
          if (seenDependencies.has(dep)) {
            report(path + '.dependsOn[' + depIndex + ']', '依赖任务不得重复：' + dep)
            continue
          }
          seenDependencies.add(dep)
          task.dependsOn.push(dep)
        }
      }
    }
    if (task.dependsOn.includes(id)) report(path + '.dependsOn', '任务不得依赖自身（任务' + id + '）')
    task.dependencyReason = textOf(raw.dependencyReason)
    if (task.dependsOn.length > 0 && (task.dependencyReason === '' || task.dependencyReason === '无')) {
      report(path + '.dependencyReason', '有依赖时必须说明实现先后关系（不得为空或写“无”）')
    }
    task.selfChecks = textList(raw.selfChecks, path + '.selfChecks', report)
    if (task.selfChecks.length === 0) report(path + '.selfChecks', '每个任务至少需要一条自检')
    task.expectations = textList(raw.expectations, path + '.expectations', report)
    task.prohibitions = textList(raw.prohibitions, path + '.prohibitions', report)
    if (task.prohibitions.length === 0) report(path + '.prohibitions', '验收侧每个任务至少需要一条禁止')
    if (raw.files === undefined || raw.files === null) report(path + '.files', '每个任务至少需要一个文件')
    task.files = normalizeFiles(raw.files, path, report)
    if (Array.isArray(raw.files) && raw.files.length === 0) report(path + '.files', '每个任务至少需要一个文件')
    task.formalAcceptance = resolveAcceptanceRefs(raw.formalAcceptance, path + '.formalAcceptance', 'task')
    model.tasks.push(task)
  }

  // 依赖引用存在性 + 任务维/执行组维成环。
  const taskById = new Map(model.tasks.map((task) => [task.id, task]))
  for (const task of model.tasks) {
    for (const dep of task.dependsOn) {
      if (!taskById.has(dep)) report('spec.tasks[' + (task.id - 1) + '].dependsOn', '依赖的任务不存在：[任务' + dep + ']')
    }
  }
  const taskCycle = findCycle(model.tasks.map((task) => task.id), (id) => {
    const task = taskById.get(id)
    return task === undefined ? [] : task.dependsOn
  })
  if (taskCycle !== null) report('spec.tasks[' + (taskCycle[0] - 1) + '].dependsOn', '任务依赖成环：' + taskCycle.join(' → '))

  const membersByGroup = new Map()
  for (const task of model.tasks) {
    if (!membersByGroup.has(task.group)) membersByGroup.set(task.group, [])
    membersByGroup.get(task.group).push(task)
  }
  const groupIds = Array.from(membersByGroup.keys()).sort((left, right) => Number(left.slice(1)) - Number(right.slice(1)))
  const declaredById = new Map(declaredGroups.map((item) => [item.id, item]))
  for (const declared of declaredGroups) {
    if (!membersByGroup.has(declared.id)) report('spec.groups[' + declared.index + '].id', '没有任务引用该执行组：' + declared.id)
  }
  model.groups = groupIds.map((groupId) => {
    const members = membersByGroup.get(groupId)
    const declared = declaredById.get(groupId)
    const declaredReason = declared === undefined ? '' : declared.reason
    const needsReason = members.length > 1 || members.some((task) => task.files.length > 1)
    const reason = declaredReason || '无'
    if (needsReason && reason === '无') {
      const why = members.length > 1 ? '包含多个任务' : '含关联文件'
      report('spec.tasks[' + (members[0].id - 1) + '].group', '执行组 ' + groupId + ' ' + why + '，须在 spec.groups 写明分组理由')
    }
    return { id: groupId, reason, members: members.map((task) => task.id) }
  })
  const groupReasonById = new Map(model.groups.map((group) => [group.id, group.reason]))
  for (const task of model.tasks) {
    task.groupReason = groupReasonById.get(task.group) === undefined ? '无' : groupReasonById.get(task.group)
    if (task.dependsOn.length === 0) task.dependencyReason = '无'
  }
  const groupCycle = findCycle(groupIds, (groupId) => {
    const out = []
    for (const task of membersByGroup.get(groupId) || []) {
      for (const dep of task.dependsOn) {
        const depTask = taskById.get(dep)
        if (depTask !== undefined && depTask.group !== groupId) out.push(depTask.group)
      }
    }
    return out
  })
  if (groupCycle !== null) {
    const firstMembers = membersByGroup.get(groupCycle[0]) || []
    const firstIndex = firstMembers.length === 0 ? 0 : firstMembers[0].id - 1
    report('spec.tasks[' + firstIndex + '].group', '执行组依赖成环：' + groupCycle.join(' → '))
  }

  if (spec.closure !== undefined && spec.closure !== null) {
    if (!isPlainObject(spec.closure)) report('spec.closure', '必须是对象')
    else {
      const closurePath = 'spec.closure'
      const closure = {
        files: normalizeFiles(spec.closure.files, closurePath, report, true),
        resources: textOf(spec.closure.resources),
        actions: textList(spec.closure.actions, closurePath + '.actions', report),
        selfChecks: textList(spec.closure.selfChecks, closurePath + '.selfChecks', report),
        expectations: textList(spec.closure.expectations, closurePath + '.expectations', report),
        prohibitions: textList(spec.closure.prohibitions, closurePath + '.prohibitions', report),
        formalAcceptance: resolveAcceptanceRefs(spec.closure.formalAcceptance, closurePath + '.formalAcceptance', 'closure'),
      }
      if (closure.actions.length === 0) report(closurePath + '.actions', '收尾至少需要一条收尾动作')
      if (closure.selfChecks.length === 0) report(closurePath + '.selfChecks', '收尾至少需要一条自检')
      if (closure.expectations.length === 0) report(closurePath + '.expectations', '验收收尾至少需要一条期望')
      if (closure.prohibitions.length === 0) report(closurePath + '.prohibitions', '验收收尾至少需要一条禁止')
      model.closure = closure
    }
  }

  if (spec.globalAcceptance !== undefined && spec.globalAcceptance !== null) {
    if (!isPlainObject(spec.globalAcceptance)) report('spec.globalAcceptance', '必须是对象')
    else {
      const globalPath = 'spec.globalAcceptance'
      const globalAcceptance = {
        expectations: textList(spec.globalAcceptance.expectations, globalPath + '.expectations', report),
        prohibitions: textList(spec.globalAcceptance.prohibitions, globalPath + '.prohibitions', report),
        formalAcceptance: resolveAcceptanceRefs(spec.globalAcceptance.formalAcceptance, globalPath + '.formalAcceptance', 'global'),
      }
      if (globalAcceptance.expectations.length === 0) report(globalPath + '.expectations', '全局验收至少需要一条期望')
      if (globalAcceptance.prohibitions.length === 0) report(globalPath + '.prohibitions', '全局验收至少需要一条禁止')
      model.globalAcceptance = globalAcceptance
    }
  }

  // C 类可修检查（十六项）：检查签名重复、任务与检查独占资源跨组、referencePathIssue 路径词法检查、
  // workdirIssue、主关联文件重复、跨任务文件重复、收尾与任务文件重叠、锚点占位、验收定位占位与旧行号、
  // 期望占位、空文件例外唯一修改点、删除三要素、生成来源自指、parseResources 格式、验收任务任务级期望。
  // 全部走 report(path, message) 产出 spec 字段路径诊断；文案逐条对齐 lib/save-plan-validation.js 的同名检查。
  const checkSignatures = new Map()
  model.checks.forEach((check, index) => {
    const checkPath = 'spec.checks[' + index + ']'
    if (check.workdir !== '') {
      const checkWorkdirIssue = workdirIssue(check.workdir)
      if (checkWorkdirIssue !== null) report(checkPath + '.workdir', checkWorkdirIssue)
    }
    if (check.resources !== '') {
      const parsedResources = parseResources(check.resources)
      if (parsedResources.issue !== null) report(checkPath + '.resources', parsedResources.issue)
    }
    if (check.evidenceMode === '' || check.workdir === '' || check.checks.length === 0) return
    const signature = JSON.stringify([check.evidenceMode, workdirKey(check.workdir), check.checks])
    if (checkSignatures.has(signature)) report(checkPath + '.checks', DUPLICATE_CHECK_MESSAGE)
    else checkSignatures.set(signature, check.specId)
  })
  const checkResourceGroups = new Map()
  model.checks.forEach((check, index) => {
    if (check.resources === '' || !REVIEW_GROUP_RE.test(check.reviewGroup)) return
    const parsedResources = parseResources(check.resources)
    for (const resource of parsedResources.ids) {
      if (!checkResourceGroups.has(resource)) checkResourceGroups.set(resource, check.reviewGroup)
      else if (checkResourceGroups.get(resource) !== check.reviewGroup) report('spec.checks[' + index + '].resources', '相同独占资源的检查必须归入同一验收组')
    }
  })

  const taskResourceGroups = new Map()
  const fileKeyOwners = new Map()
  for (const task of model.tasks) {
    const taskPath = 'spec.tasks[' + (task.id - 1) + ']'
    if (task.resources !== '') {
      const parsedResources = parseResources(task.resources)
      if (parsedResources.issue !== null) report(taskPath + '.resources', parsedResources.issue)
      for (const resource of parsedResources.ids) {
        if (!taskResourceGroups.has(resource)) taskResourceGroups.set(resource, task.group)
        else if (taskResourceGroups.get(resource) !== task.group) report(taskPath + '.resources', '相同独占资源的数字任务必须归入同一执行组')
      }
    }
    if (task.expectations.length === 0) report(taskPath + '.expectations', '验收任务至少需要一条非空期望')
    const taskFileKeys = new Map()
    for (let fileIndex = 0; fileIndex < task.files.length; fileIndex += 1) {
      const file = task.files[fileIndex]
      const filePath = taskPath + '.files[' + fileIndex + ']'
      if (file.path !== '') {
        const filePathIssue = referencePathIssue(file.path)
        if (filePathIssue !== null) report(filePath + '.path', filePathIssue, 'spec', undefined, { type: 'pathLexical', file, issue: filePathIssue })
        const key = pathKey(file.path)
        if (taskFileKeys.has(key)) report(filePath + '.path', '同一任务的主文件和关联文件不得重复', 'spec', undefined, { type: 'duplicatePath', owner: taskFileKeys.get(key), duplicate: file, relation: 'same-task' })
        else taskFileKeys.set(key, file)
        if (!fileKeyOwners.has(key)) fileKeyOwners.set(key, { taskId: task.id, path: file.path, file })
        else if (fileKeyOwners.get(key).taskId !== task.id) report(filePath + '.path', '不同数字任务不得重复使用主文件或关联文件，即使属于同一执行组也不允许', 'spec', undefined, { type: 'duplicatePath', owner: fileKeyOwners.get(key).file, duplicate: file, relation: 'cross-task' })
      }
      for (let pointIndex = 0; pointIndex < file.points.length; pointIndex += 1) {
        const point = file.points[pointIndex]
        const pointPath = filePath + '.points[' + pointIndex + ']'
        if (file.operation === 'modify' && point.anchor !== '' && point.anchor !== EMPTY_FILE_MARKER && isPlaceholderAnchor(point.anchor)) {
          report(pointPath + '.anchor', '定位锚点必须是去首尾空白后的非空单行原文片段，不得使用文件级或执行时查找占位；省略号与略、从略、略过同样属占位', 'spec', undefined, { type: 'pointSyntax', point, field: 'anchor', reason: 'placeholder' })
        }
        if (file.operation === 'modify' && point.anchor === EMPTY_FILE_MARKER && (file.points.length !== 1 || point.location !== EMPTY_FILE_MARKER)) {
          report(pointPath + '.anchor', '空文件例外必须是唯一修改点，且修改位置与定位锚点都写“空文件”', 'spec', undefined, { type: 'pointSyntax', point, field: 'anchor', reason: 'empty-file-exception' })
        }
        if (file.operation === 'delete') {
          const action = point.action
          if (!/(整文件|整个文件|全文件)/.test(action) || !/(理由|原因|因为)/.test(action) || !/(引用|调用|清理)/.test(action)) {
            report(pointPath + '.action', '删除操作说明必须包含整文件删除、理由与引用清理')
          }
        }
        if (file.operation === 'generate') {
          for (let sourceIndex = 0; sourceIndex < point.generationSources.length; sourceIndex += 1) {
            const source = point.generationSources[sourceIndex]
            const sourceIssue = referencePathIssue(source)
            if (sourceIssue !== null) report(pointPath + '.generationSources[' + sourceIndex + ']', sourceIssue, 'spec', undefined, { type: 'generationSource', point, sourceIndex, sourceKind: 'lexical', issue: sourceIssue })
            else if (file.path !== '' && pathKey(source) === pathKey(file.path)) report(pointPath + '.generationSources[' + sourceIndex + ']', '生成来源不得指向自身', 'spec', undefined, { type: 'generationSource', point, sourceIndex, sourceKind: 'self' })
          }
        }
        const acceptanceLocation = point.acceptance.location
        if (acceptanceLocation !== '' && (isPlaceholderAnchor(acceptanceLocation) || isAcceptancePlaceholder(acceptanceLocation) || parseLocation(acceptanceLocation) !== null)) {
          report(pointPath + '.acceptance.location', '验收定位必须是修改后的符号、结构/行为条件或文件存在/不存在条件，不得使用同方案、同上、同前、纯 M 编号或旧行号占位；省略号与略、从略、略过同样属占位')
        }
        for (let expectationIndex = 0; expectationIndex < point.acceptance.expectations.length; expectationIndex += 1) {
          if (isAcceptancePlaceholder(point.acceptance.expectations[expectationIndex])) report(pointPath + '.acceptance.expectations[' + expectationIndex + ']', '客观期望不得使用同方案、同上、同前或纯 M 编号占位；省略号与略、从略、略过同样属占位')
        }
      }
    }
    reportModificationRangeOverlaps(task.files, taskPath, report)
  }

  if (model.closure !== null) {
    if (model.closure.resources !== '') {
      const parsedResources = parseResources(model.closure.resources)
      if (parsedResources.issue !== null) report('spec.closure.resources', parsedResources.issue)
    }
    for (let fileIndex = 0; fileIndex < model.closure.files.length; fileIndex += 1) {
      const file = model.closure.files[fileIndex]
      if (file.path === '') continue
      const filePathIssue = referencePathIssue(file.path)
      if (filePathIssue !== null) report('spec.closure.files[' + fileIndex + '].path', filePathIssue, 'spec', undefined, { type: 'pathLexical', file, issue: filePathIssue })
      if (fileKeyOwners.has(pathKey(file.path))) report('spec.closure.files[' + fileIndex + '].path', '收尾文件不得与数字任务修改文件重叠', 'spec', undefined, { type: 'duplicatePath', owner: fileKeyOwners.get(pathKey(file.path)).file, duplicate: file, relation: 'closure-overlap' })
    }
    reportModificationRangeOverlaps(model.closure.files, 'spec.closure', report)
  }

  // 备份派生：只收 operation 为 modify 或 delete 且路径非空的文件，先按 model.tasks 顺序
  // 再按 model.closure.files 顺序，用 pathKey 去重并保持首次出现顺序。
  // 名称净化复用 sanitizeTaskName；这里只拼目录名，14 位时间戳由调用方 stampBackupDir 补。
  const backupFiles = []
  const backupSeenKeys = new Set()
  const collectBackupFile = (file) => {
    if (file === null || typeof file !== 'object') return
    if (file.operation !== 'modify' && file.operation !== 'delete') return
    if (file.path === '') return
    const key = pathKey(file.path)
    if (backupSeenKeys.has(key)) return
    backupSeenKeys.add(key)
    backupFiles.push(file.path)
  }
  for (const task of model.tasks) {
    if (!Array.isArray(task.files)) continue
    for (const file of task.files) collectBackupFile(file)
  }
  if (model.closure !== null && Array.isArray(model.closure.files)) {
    for (const file of model.closure.files) collectBackupFile(file)
  }
  const rawBackupFolder = typeof spec.backupFolder === 'string' ? spec.backupFolder : ''
  const backupFolder = sanitizeTaskName(rawBackupFolder)
  if (backupFiles.length !== 0 && rawBackupFolder === '') {
    report('spec.backupFolder', '方案含 operation 为 modify 或 delete 的文件，必须填写备份文件夹名')
  }
  if (rawBackupFolder !== '' && backupFolder === '') {
    report('spec.backupFolder', '备份文件夹名净化后为空，只允许字母、数字、下划线、连字符与汉字')
  }
  if (rawBackupFolder.length > SAVE_PLAN_SPEC_LIMITS.maxBackupFolderNameLen) {
    report('spec.backupFolder', '备份文件夹名最长 ' + SAVE_PLAN_SPEC_LIMITS.maxBackupFolderNameLen + ' 字')
  }
  if (backupFiles.length !== 0) {
    model.backup = {
      folder: backupFolder,
      stamp: '',
      dir: '.extra-plan/' + backupFolder,
      files: backupFiles,
    }
  }

  // 孤儿检查：每个检查至少被任务、收尾或全局验收引用一次。
  model.checks.forEach((check, index) => {
    if (check.specId === '') return
    if (!referenced.has(check.specId)) report('spec.checks[' + index + '].id', '检查 ' + check.specId + ' 未被任务、收尾或全局验收引用（孤儿检查）')
  })

  specFailureFacts.set(model, finalizeSpecFailureFacts(model, rawFailureFacts))
  return model
}
