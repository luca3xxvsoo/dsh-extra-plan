import { join } from 'node:path'
import { PROBE_LIMITS, RANGE_FORMAT_HINT, LINE_FORMAT_HINT, sanitizeTaskName, sessionTagOf, saveArtifactBase, renderSavePlan, encodeSpecDraft, renderProbeMarkdown, renderSaveProbe, extractProbeEvidenceRefs, stampBackupDir } from './save-contract.js'
import { validateProbe } from './save-probe-validation.js'
import { resolveWorkspacePath, assertAllowedPath } from './path-policy.js'
import { validateSavePlanContract } from './save-plan-validation.js'
import { cwdOf, pathContextOf, unexploredMarkerOf, verifyPlanSources, verifyProbeEvidenceRef, anchorLookupPoint, createSourceEntryResolver, resolvePlanDirectoryIdentity } from './save-source-verification.js'
import { normalizeSpec, specToolParameters, unknownSpecDiagnosticOf, specFailureFactsOf } from './save-plan-spec.js'
import { buildSummaryFromModel } from './save-plan-model-summary.js'
import { renderPlanMarkdown, renderChecklistMarkdown } from './save-plan-render.js'
import { DUPLICATE_CHECK_MESSAGE, canonicalEncodingOf, isLocalAbsoluteFilePath, pathKey, pointIdentity, workdirIssue, workdirKey } from './save-plan-shared-checks.js'
import { errorCodeOf } from './runtime-static.js'
import { toolExecutionOf } from './host/tool-execution.js'

export { cwdOf, pathContextOf, unexploredMarkerOf, verifyPlanSources, verifyProbeEvidenceRef }

export function specDiagnosticsMessage(diagnostics) {
  const groups = new Map()
  diagnostics.forEach((item, index) => {
    const parsed = unknownSpecDiagnosticOf(diagnostics, index) ?? parseSpecDiagnostic(item)
    const key = parsed === null ? 'raw:' + index : 'message:' + parsed.message
    let group = groups.get(key)
    if (group === undefined) {
      group = { parsed: parsed !== null, message: parsed === null ? '' : parsed.message, entries: [] }
      groups.set(key, group)
    }
    group.entries.push({ item, parsed })
  })
  const lines = []
  for (const group of groups.values()) {
    const folded = foldSpecDiagnosticGroup(group)
    if (folded === null) {
      for (const entry of group.entries) lines.push('- ' + entry.item)
    } else {
      lines.push(folded.title, ...folded.lines)
    }
  }
  return 'spec 结构规范失败：\n' + lines.join('\n')
}

// 诊断串按第一个全角冒号切成 spec 字段路径与说明原文；切不出时返回 null，由调用方按行原样输出。
function parseSpecDiagnostic(item) {
  if (typeof item !== 'string') return null
  const colon = item.indexOf('：')
  if (colon <= 0) return null
  return { fieldPath: item.slice(0, colon), message: item.slice(colon + 1) }
}

// 同说明 ≥2 条才折叠：按首次出现顺序归并父路径与字段；任一条末段是下标、父路径是根 spec 或切不出全角冒号时整组退回逐条原样。
function foldSpecDiagnosticGroup(group) {
  const entries = group.entries
  if (!group.parsed || entries.length < 2) return null
  const children = []
  const byParent = new Map()
  for (const entry of entries) {
    const { fieldPath } = entry.parsed
    const dot = fieldPath?.lastIndexOf('.')
    if (dot !== undefined && dot <= 0) return null
    const parent = dot === undefined ? entry.parsed.parent : fieldPath.slice(0, dot)
    let field = dot === undefined ? entry.parsed.field : fieldPath.slice(dot + 1)
    if (parent === 'spec' || (dot !== undefined && (field === '' || field.endsWith(']')))) return null
    if (dot === undefined && !/^[\p{L}\p{N}_$-]+$/u.test(field)) field = JSON.stringify(field)
    let child = byParent.get(parent)
    if (child === undefined) {
      child = { parent, fields: [] }
      byParent.set(parent, child)
      children.push(child)
    }
    if (!child.fields.includes(field)) child.fields.push(field)
  }
  const lines = []
  for (const child of children) {
    const shape = specDiagnosticShapeOf(child.parent)
    const last = lines.length === 0 ? null : lines[lines.length - 1]
    if (last !== null && last.skeleton === shape.skeleton && sameSpecFieldList(last.fields, child.fields)) {
      const changed = []
      for (let i = 0; i < last.indices.length; i += 1) {
        if (last.indices[i] !== shape.indices[i]) changed.push(i)
      }
      if (changed.length === 1 && (last.mergedAt === -1 || last.mergedAt === changed[0])) {
        const at = changed[0]
        if (last.mergedAt === -1) {
          last.mergedAt = at
          last.mergedValues = [last.indices[at], shape.indices[at]]
        } else {
          last.mergedValues.push(shape.indices[at])
        }
        continue
      }
    }
    lines.push({ parent: child.parent, fields: child.fields, skeleton: shape.skeleton, indices: shape.indices, mergedAt: -1, mergedValues: null })
  }
  const parallel = lines.some((line) => line.mergedAt !== -1)
  const title = '- ' + group.message + '（' + entries.length + ' 处' + (parallel ? '，方括号内为并列的多个下标，逐个各一条' : '') + '）：'
  return {
    title,
    lines: lines.map((line) => '  ' + renderSpecDiagnosticParent(line) + '：' + line.fields.join('、')),
  }
}

// 父路径形状：数字下标位抽象为同一形状并记录各下标位数值，供相邻子行判断是否仅一个下标位不同。
function specDiagnosticShapeOf(parent) {
  const indices = []
  const skeleton = parent.replace(/\[(\d+)\]/g, (_match, digits) => {
    indices.push(Number(digits))
    return '[]'
  })
  return { skeleton, indices }
}

function sameSpecFieldList(left, right) {
  return left.length === right.length && left.every((field, index) => field === right[index])
}

function renderSpecDiagnosticParent(line) {
  if (line.mergedAt === -1) return line.parent
  let position = -1
  return line.parent.replace(/\[(\d+)\]/g, (match) => {
    position += 1
    return position === line.mergedAt ? '[' + line.mergedValues.join(',') + ']' : match
  })
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

// 文本层复核：合同、源与证据逐项收集，首错不中断，返回失败数组（空数组表示全部通过）。
function verifyPlanDocuments(planText, checklistText, { pathContext, resolver, toolLabel = 'save_plan', skipEmptyLocation = false, summary }) {
  const failures = []
  const contract = validateSavePlanContract(planText, checklistText, { skipEmptyLocation, workspaceRoot: pathContext?.workspaceRoot })
  if (!contract.ok) failures.push({ stage: 'contract', message: contract.error, contract, layer: 'text' })
  if (pathContext === null) return failures
  const contractSummary = contract.ok ? contract.summary : summary
  let sourceState = null
  if (contractSummary !== undefined && contractSummary !== null) {
    try {
      sourceState = resolver ? resolver.verify(contractSummary) : verifyPlanSources(contractSummary, pathContext)
    } catch (error) {
      const detail = messageOf(error)
      failures.push({ stage: 'source', message: toolLabel + ': 源核实失败：' + detail, detail, layer: 'text' })
    }
  }
  // 证据引用不依赖合同摘要：合同失败后证据核实仍逐条执行，后续引用不因首错跳过。
  const evidenceState = sourceState === null ? { cache: new Map() } : sourceState
  for (const reference of extractProbeEvidenceRefs(planText)) {
    try {
      verifyProbeEvidenceRef(reference, evidenceState, pathContext, toolLabel === 'save_plan' ? 'save_plan' : '')
    } catch (error) {
      const detail = messageOf(error)
      failures.push({ stage: 'evidence', message: detail, detail, layer: 'text' })
    }
  }
  return failures
}

// 模型文本遍历：只走普通对象、数组与字符串（Map 等宿主结构跳过），路径按字段名递归拼接。
function walkModelText(value, path, visit) {
  if (typeof value === 'string') {
    visit(value, path)
    return
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) walkModelText(value[index], path + '[' + index + ']', visit)
    return
  }
  if (value === null || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return
  for (const key of Object.keys(value)) {
    // 根层诊断可能回显输入，但自身不是用户字段，不参与标记和证据扫描。
    if (path === '' && key === 'diagnostics') continue
    walkModelText(value[key], path === '' ? key : path + '.' + key, visit)
  }
}

// 文件条目带 spec 字段路径：锚点诊断据此定位，不依赖渲染行号。
function modelFileEntries(model) {
  const entries = []
  const tasks = Array.isArray(model.tasks) ? model.tasks : []
  for (let taskIndex = 0; taskIndex < tasks.length; taskIndex += 1) {
    const files = Array.isArray(tasks[taskIndex].files) ? tasks[taskIndex].files : []
    for (let fileIndex = 0; fileIndex < files.length; fileIndex += 1) {
      entries.push({ file: files[fileIndex], specPath: 'spec.tasks[' + taskIndex + '].files[' + fileIndex + ']' })
    }
  }
  const closureFiles = model.closure !== null && model.closure !== undefined && Array.isArray(model.closure.files) ? model.closure.files : []
  for (let fileIndex = 0; fileIndex < closureFiles.length; fileIndex += 1) {
    entries.push({ file: closureFiles[fileIndex], specPath: 'spec.closure.files[' + fileIndex + ']' })
  }
  return entries
}

function modelMarkerHits(model) {
  const hits = []
  walkModelText(model, '', (text, path) => {
    const marker = unexploredMarkerOf(text)
    if (marker !== null) hits.push({ marker, path: 'spec.' + path })
  })
  return hits
}

function modelEvidenceRefs(model) {
  const refs = new Set()
  walkModelText(model, '', (text) => {
    for (const reference of extractProbeEvidenceRefs(text)) refs.add(reference)
  })
  return Array.from(refs)
}

// 规范层事实由 normalizeSpec 旁路提供；账本按任务及各自文件原序记录，收尾最后，按记录序号、点位/来源 id 与结构化 kind 匹配，只供模型层。
function buildSuppressionLedger(model, recordCount) {
  const facts = specFailureFactsOf(model)
  const records = []
  for (let index = 0; index < recordCount; index += 1) {
    const fact = facts.records[index]
    const record = {
      pathLexical: fact !== undefined && fact.pathLexical !== null && fact.pathLexical !== undefined,
      duplicateOwners: new Set(),
      blockedPoints: new Set(),
      generationSourceLexical: new Map(),
      generationSourceSelf: new Map(),
      anchorResolveFailure: null,
      anchorPointFailures: new Map(),
    }
    records.push(record)
    if (fact === undefined) continue
    for (const syntax of fact.pointSyntax || []) record.blockedPoints.add(syntax.pointId)
    for (const source of fact.generationSources || []) {
      const byPoint = source.kind === 'lexical' ? record.generationSourceLexical : record.generationSourceSelf
      let indices = byPoint.get(source.pointId)
      if (indices === undefined) {
        indices = new Set()
        byPoint.set(source.pointId, indices)
      }
      indices.add(source.sourceIndex)
    }
  }
  // 同一规范重复路径组内这里只登记更早候选，真实目标 owner 由源核实中首次成功解析的记录确定。
  const duplicateParent = Array.from({ length: recordCount }, (_unused, index) => index)
  const findDuplicateRoot = (ordinal) => {
    let root = ordinal
    while (duplicateParent[root] !== root) root = duplicateParent[root]
    while (duplicateParent[ordinal] !== ordinal) {
      const next = duplicateParent[ordinal]
      duplicateParent[ordinal] = root
      ordinal = next
    }
    return root
  }
  const duplicateMembers = new Set()
  for (const pair of facts.duplicateRecords || []) {
    if (!Number.isInteger(pair.owner) || !Number.isInteger(pair.duplicate)) continue
    if (pair.owner < 0 || pair.owner >= recordCount || pair.duplicate < 0 || pair.duplicate >= recordCount) continue
    if (pair.owner === pair.duplicate) continue
    const ownerRoot = findDuplicateRoot(pair.owner)
    const duplicateRoot = findDuplicateRoot(pair.duplicate)
    if (ownerRoot !== duplicateRoot) duplicateParent[duplicateRoot] = ownerRoot
    duplicateMembers.add(pair.owner)
    duplicateMembers.add(pair.duplicate)
  }
  const duplicateGroups = new Map()
  for (const ordinal of duplicateMembers) {
    const root = findDuplicateRoot(ordinal)
    let members = duplicateGroups.get(root)
    if (members === undefined) {
      members = []
      duplicateGroups.set(root, members)
    }
    members.push(ordinal)
  }
  for (const members of duplicateGroups.values()) {
    members.sort((left, right) => left - right)
    for (let index = 0; index < members.length; index += 1) {
      for (let earlier = 0; earlier < index; earlier += 1) records[members[index]].duplicateOwners.add(members[earlier])
    }
  }
  return { records }
}

// resolver.resolve 的失败描述：validation 重包读内部标记；原生 resolve 阶段 path-policy 错误读 .code。
function anchorResolveFailureOf(error) {
  const marked = error !== null && typeof error === 'object' && error.sourceFailure !== null && typeof error.sourceFailure === 'object' ? error.sourceFailure : null
  if (marked !== null) {
    return {
      kind: typeof marked.kind === 'string' ? marked.kind : 'PATH_POLICY',
      code: typeof marked.code === 'string' ? marked.code : '',
      stage: typeof marked.stage === 'string' ? marked.stage : '',
    }
  }
  const code = errorCodeOf(error)
  if (code !== '') return { kind: 'PATH_POLICY', code, stage: 'resolve' }
  return { kind: 'TARGET_RESOLVE_FAILED', code: '', stage: 'resolve' }
}

function recordAnchorPointFailure(record, pointId, failure) {
  if (failure === null || failure === undefined || typeof failure.kind !== 'string') return
  let kinds = record.anchorPointFailures.get(pointId)
  if (kinds === undefined) {
    kinds = new Set()
    record.anchorPointFailures.set(pointId, kinds)
  }
  kinds.add(failure.kind)
}

function checkWorkdirDiagnostics(model, pathContext) {
  const diagnostics = []
  const identities = new Map()
  const lexicalSignatures = new Set()
  const actualSignatures = new Set()
  model.checks.forEach((check, index) => {
    if (workdirIssue(check.workdir) !== null) return
    const specPath = 'spec.checks[' + index + ']'
    const lexicalKey = workdirKey(check.workdir)
    let actualKey = identities.get(lexicalKey)
    if (actualKey === undefined) {
      try {
        actualKey = pathKey(resolvePlanDirectoryIdentity(pathContext, check.workdir, isLocalAbsoluteFilePath(check.workdir), 'save-plan-workdir'))
        identities.set(lexicalKey, actualKey)
      } catch (error) {
        diagnostics.push(specPath + '.workdir：' + messageOf(error))
        return
      }
    }
    if (check.evidenceMode === '' || check.checks.length === 0) return
    const lexical = JSON.stringify([check.evidenceMode, lexicalKey, check.checks])
    // 同写法重复已经由 spec 校验报告；此层只报上下文可以认出的等价目录。
    if (lexicalSignatures.has(lexical)) return
    lexicalSignatures.add(lexical)
    const actual = JSON.stringify([check.evidenceMode, actualKey, check.checks])
    if (actualSignatures.has(actual)) diagnostics.push(specPath + '.checks：' + DUPLICATE_CHECK_MESSAGE)
    else actualSignatures.add(actual)
  })
  return diagnostics
}

// 只准备和核实正文，不写文件；初次保存和待修区复验使用同一反查、摘要与渲染顺序。
// 失败检查全部在渲染之前：锚点反查（命中即回填 point.location）→ 未探查扫描 → 上下文 → 摘要 → 源核实 → 证据核实；
// 全部通过后才渲染，渲染产物再交文本层 verifyPlanDocuments 复核（第二道防线与往返自证）。
export function preparePlanDocuments(model, { pathContext, contextError, toolLabel = 'save_plan', verifyText = true }) {
  const files = modelFileEntries(model)
  const hasInvalidModifyEncoding = files.some(({ file }) => file.operation === 'modify' && canonicalEncodingOf(file.encoding) === null)
  const resolver = pathContext === null ? null : createSourceEntryResolver(pathContext)
  const lookupDiagnostics = []
  const suppressionLedger = buildSuppressionLedger(model, files.length)
  if (resolver !== null) {
    for (let recordIndex = 0; recordIndex < files.length; recordIndex += 1) {
      const { file, specPath } = files[recordIndex]
      const ledgerRecord = suppressionLedger.records[recordIndex]
      if (file.operation !== 'modify' || canonicalEncodingOf(file.encoding) === null) continue
      let entry
      try {
        entry = resolver.resolve(file.path, { encoding: file.encoding })
      } catch (error) {
        const failure = anchorResolveFailureOf(error)
        ledgerRecord.anchorResolveFailure = failure
        // D1：规范层已报同一记录路径词法且这里是 resolve 阶段 path-policy 拒绝时，锚点层不再复述；账本仍供源核实跳过。
        const duplicateOfSpecPathLexical = ledgerRecord.pathLexical && failure.kind === 'PATH_POLICY' && failure.code !== '' && failure.stage === 'resolve'
        if (!duplicateOfSpecPathLexical) lookupDiagnostics.push('锚点未找到：' + file.path + '（' + messageOf(error) + '；spec 字段：' + specPath + '）')
        continue
      }
      for (let pointIndex = 0; pointIndex < file.points.length; pointIndex += 1) {
        const point = file.points[pointIndex]
        const pointId = pointIdentity(point)
        // D2/D3：规范层已报该点位 anchor/range 语法诊断，跳过反查不报锚点未找到；账本供源核实跳过 location 格式级联。
        if (ledgerRecord.blockedPoints.has(pointId)) continue
        const pointFailures = []
        const pointMessages = anchorLookupPoint(entry, file.path, point, pointFailures)
        for (const failure of pointFailures) recordAnchorPointFailure(ledgerRecord, pointId, failure)
        for (const message of pointMessages) {
          lookupDiagnostics.push(message + '（spec 字段：' + specPath + '.points[' + pointIndex + ']）')
        }
      }
    }
  }
  const failures = []
  if (lookupDiagnostics.length > 0) {
    failures.push({ stage: 'anchor', message: toolLabel + ': 锚点反查失败：\n' + lookupDiagnostics.map((item) => '- ' + item).join('\n'), diagnostics: lookupDiagnostics, layer: 'model' })
  }
  // 未探查标记在 model 文本上扫描，与草稿工具 rejectMarker 同口径：带命中原文与 spec 字段路径。
  const markerHits = modelMarkerHits(model)
  if (markerHits.length > 0) {
    failures.push({
      stage: 'unexplored',
      message: toolLabel + ': 方案中包含方括号包裹的未探查/待确认标记。请先申请追加预算继续探查，确认所有项均已探查核实后再调用 save_plan'
        + markerHits.map((hit) => '\n- 命中标记「' + hit.marker + '」：' + hit.path).join(''),
      markers: markerHits,
      layer: 'model',
    })
  }
  const needsPathContext = files.some(({ file }) => file.operation === 'modify' && file.points.some((point) => point.location === ''))
  if (pathContext === null && needsPathContext) {
    const detail = contextError === null || contextError === undefined ? 'save_plan: 无法解析允许写入的落盘目录，无法落盘' : messageOf(contextError)
    failures.push({ stage: 'context', message: detail, detail, layer: 'model' })
  }
  let modelSummary = null
  if (pathContext !== null) {
    const workdirDiagnostics = checkWorkdirDiagnostics(model, pathContext)
    if (workdirDiagnostics.length > 0) {
      failures.push({ stage: 'workdir', message: toolLabel + ': 工作目录核实失败：\n' + workdirDiagnostics.map((item) => '- ' + item).join('\n'), diagnostics: workdirDiagnostics, layer: 'model' })
    }
    // 摘要必须基于已回填 location 的 model 构建，源核实的 modificationLocation 才与锚点命中一致。
    try {
      modelSummary = buildSummaryFromModel(model)
    } catch (error) {
      if (failures.length === 0) throw new Error(toolLabel + ': 摘要构建失败（插件内部缺陷，请勿用 edit_plan_draft 修复）：' + messageOf(error))
    }
    if (modelSummary !== null) {
      let sourceState = null
      try {
        sourceState = resolver === null ? verifyPlanSources(modelSummary, pathContext) : resolver.verify(modelSummary, { suppression: suppressionLedger })
      } catch (error) {
        const detail = messageOf(error)
        failures.push({ stage: 'source', message: toolLabel + ': 源核实失败：' + detail, detail, layer: 'model' })
      }
      const evidenceState = sourceState === null ? { cache: new Map() } : sourceState
      for (const reference of modelEvidenceRefs(model)) {
        try {
          verifyProbeEvidenceRef(reference, evidenceState, pathContext, toolLabel === 'save_plan' ? 'save_plan' : '')
        } catch (error) {
          const detail = messageOf(error)
          failures.push({ stage: 'evidence', message: detail, detail, layer: 'model' })
        }
      }
    }
  }
  if (failures.length > 0) return { failures }
  // 调用方声明不做文本层复核（例如 spec 已带结构诊断），或修改记录缺少有效源编码时，不渲染。
  if (verifyText !== true || hasInvalidModifyEncoding) return { failures }
  // 渲染推迟到全部失败检查通过之后；渲染失败属插件内部缺陷，不落草稿。
  let planText
  let checklistText
  try {
    planText = renderPlanMarkdown(model)
    checklistText = renderChecklistMarkdown(model)
  } catch (error) {
    throw new Error(toolLabel + ': 渲染保真失败（插件内部缺陷，请勿用 edit_plan_draft 修复）：' + messageOf(error))
  }
  const textFailures = verifyPlanDocuments(planText, checklistText, { pathContext, resolver, toolLabel, skipEmptyLocation: true, summary: modelSummary })
  return { planText, checklistText, failures: textFailures }
}

// getAdditionalWorkspaceRoots 可选：每次调用只 await 一次并固化进本次 pathContext；未提供按 [] 处理。
async function fetchAdditionalRoots(exec, signal, getAdditionalWorkspaceRoots) {
  signal?.throwIfAborted()
  try {
    const roots = await getAdditionalWorkspaceRoots(exec)
    return Array.isArray(roots) ? roots : []
  } finally {
    signal?.throwIfAborted()
  }
}

// 两个工具共享会话/目录/base 构造，但各自保留参数校验与提交形状；失败只由本次调用处理。
function resolveSaveContext(args, agentRef, savePlanDir, cwd, getPathContext, additionalWorkspaceRoots) {
  const session = agentRef !== undefined && agentRef !== null ? agentRef.session : undefined
  const header = session !== undefined && session !== null && session.header !== undefined && session.header !== null ? session.header : undefined
  const sessionId = header === undefined ? undefined : header.id
  const sessionTag = sessionTagOf(sessionId)
  const pathContext = cwd === '' ? null : pathContextOf(cwd, getPathContext, additionalWorkspaceRoots)
  const directoryTarget = pathContext === null ? null : assertAllowedPath(pathContext, resolveWorkspacePath(pathContext, savePlanDir, { purpose: 'save-artifacts' }))
  const dir = directoryTarget === null ? '' : directoryTarget.path
  const nameSeg = sanitizeTaskName(args !== undefined && args !== null && typeof args === 'object' ? args.taskName : undefined)
  const base = saveArtifactBase(nameSeg, sessionId)
  return { cwd, sessionTag, dir, base, pathContext }
}

// save_plan/save_probe 工具定义只捕获显式目录与持久化依赖，不持有宿主会话状态。
export function createSaveToolFactories({ savePlanDir, atomicCommit, atomicReplace, getPathContext, getAdditionalWorkspaceRoots }) {
  // 草稿与正式工件同形落盘：优先 atomicReplace；未提供时回落 atomicCommit（同一套目录/文件授权）。
  // 两者签名不同（atomicReplace(dir, files, …) / atomicCommit(dir, base, files, …)），回落时按各自形状调用。
  function replaceFiles(dir, base, files, pathContext) {
    if (typeof atomicReplace === 'function') return atomicReplace(dir, files, undefined, { pathContext })
    return atomicCommit(dir, base, files, undefined, { pathContext })
  }

  // 失败草稿：仅当上下文可用（context 非 null 且 dir 非空串）时写 <dir>/draft 下的 .md_mid，
  // 供 edit_plan_draft 就地修复后重跑校验；上下文不可用时只降级为一句提示，禁止拼接落盘路径。
  // 草稿写失败只降级说明，绝不掩盖调用方原本要抛出的报错。
  function dumpDrafts(context, signal, plan, checklist) {
    signal?.throwIfAborted()
    if (context === null || context === undefined || typeof context.dir !== 'string' || context.dir === '') {
      return '（草稿未写成：无可写目录）'
    }
    const draftDir = join(context.dir, 'draft')
    const planName = `方案-${context.base}.md_mid`
    const checkName = `验收-${context.base}.md_mid`
    try {
      replaceFiles(draftDir, context.base, [{ name: planName, content: plan }, { name: checkName, content: checklist }], context.pathContext)
    } catch (error) {
      return '（草稿未写成：' + (error instanceof Error ? error.message : String(error)) + '）'
    }
    const relativeOf = (name) => join(savePlanDir, 'draft', name).replace(/\\/g, '/')
    return '\n可用 edit_plan_draft 修改草稿，校验通过即转正。\n草稿：' + relativeOf(planName) + '、' + relativeOf(checkName)
  }

  function defineSavePlan() {
    return {
      name: 'save_plan',
      description: '用 spec 保存方案与验收，返回两条路径。方案写明目标、步骤、文件、命令、风险与回滚，保留精确位置与数值。modify 非空文件的每个修改点必须填写起止两端的 range（段写 L41-43，单行写 L41-41），单点跨度不超过 120 行、超出拆成多个 M 点。源文件严格解码并去 BOM 后确实为空时，anchor 填「空文件」，省略 range。验收每条以「[任务N]」开头，写明文件、精确期望和禁止项；两份工件不引用其他方案、验收内容。',
      parameters: specToolParameters,
      output: {
        schema: {
          type: 'object',
          properties: { paths: { type: 'array', items: { type: 'string' } } },
          required: ['paths'],
          additionalProperties: false,
        },
        render(_args, value) {
          return renderSavePlan(value)
        },
      },
      timeoutMs: 30000,
      async execute(args, exec) {
        const { agentRef, signal } = toolExecutionOf(exec)
        signal?.throwIfAborted()
        if (args === null || typeof args !== 'object' || args.spec === null || typeof args.spec !== 'object' || Array.isArray(args.spec)) {
          throw new Error('save_plan: spec 参数缺失或非对象，请传入 spec')
        }
        if (typeof args.taskName === 'string' && args.taskName.length > PROBE_LIMITS.maxTaskNameLen) {
          throw new Error('save_plan: taskName 超过 ' + PROBE_LIMITS.maxTaskNameLen + ' 字，请缩短后重试')
        }
        const model = normalizeSpec(args.spec)
        const specError = model.diagnostics.length === 0 ? '' : 'save_plan: ' + specDiagnosticsMessage(model.diagnostics)
        if (model.draftKind === 'reject') throw new Error(specError + '\n请修正 spec 后重新提交')
        const cwd = cwdOf(exec)
        let contextError = null
        let context = null
        if (cwd === '') contextError = new Error('save_plan: 会话缺少工作区路径，无法落盘')
        else {
          try {
            const roots = typeof getAdditionalWorkspaceRoots === 'function' ? await fetchAdditionalRoots(exec, signal, getAdditionalWorkspaceRoots) : []
            signal?.throwIfAborted()
            const resolved = resolveSaveContext(args, agentRef, savePlanDir, cwd, getPathContext, roots)
            if (resolved.sessionTag === '') contextError = new Error('save_plan: 会话缺少有效标识，无法隔离落盘事务')
            else if (resolved.pathContext === null || resolved.pathContext === undefined || resolved.dir === '') contextError = new Error('save_plan: 无法解析允许写入的落盘目录，无法落盘')
            else context = resolved
          } catch (error) {
            signal?.throwIfAborted()
            contextError = error
            context = null
          }
        }
        // spec 有诊断时不立即落草稿：tasks 为非空数组且 checks 为数组才继续按 model 跑下游，否则只报 spec 诊断。
        const downstreamReady = Array.isArray(args.spec.tasks) && args.spec.tasks.length > 0 && Array.isArray(args.spec.checks)
        let failures = []
        let planText
        let checklistText
        // 备份目录时间戳只在落盘前补一次：渲染读 model.backup，草稿仍封存 args.spec 原值。
        if (model.backup !== null && typeof model.backup === 'object') model.backup.dir = stampBackupDir(model.backup)
        if (specError === '' || downstreamReady) {
          const prepared = preparePlanDocuments(model, {
            pathContext: context === null ? null : context.pathContext, contextError, verifyText: specError === '',
          })
          failures = prepared.failures
          planText = prepared.planText
          checklistText = prepared.checklistText
        }
        // 文本层（渲染产物）复核不一致说明渲染往返失真：插件内部缺陷，不落草稿；
        // 派遣摘要超限是文本层合同的可修项，仍走 JSON 待修区。
        const divergence = failures.find((item) => item.layer === 'text' && item.stage !== 'unexplored'
          && !(item.stage === 'contract' && item.contract !== undefined && item.contract !== null && item.contract.limitExceeded === true))
        if (divergence !== undefined) {
          throw new Error('save_plan: 渲染往返自证失败（插件内部缺陷，请勿用 edit_plan_draft 修复）：' + divergence.message)
        }
        if (specError !== '' || failures.length > 0) {
          // 所有失败出口统一落 JSON 待修区草稿：封存 args.spec 原值，不是归一化后的 model。
          const messages = specError === '' ? failures.map((item) => item.message) : [specError, ...failures.map((item) => item.message)]
          if (context === null) {
            // 上下文项已在 failures 里报过时不重复拼接同一条原因。
            const contextNote = contextError === null || contextError === undefined ? 'save_plan: 无法解析允许写入的落盘目录，无法落盘' : messageOf(contextError)
            const repeated = failures.some((item) => item.stage === 'context' && item.message === contextNote)
            throw new Error(messages.join('\n') + (repeated ? '' : '\n' + contextNote) + dumpDrafts(context, signal))
          }
          let draft
          try {
            draft = encodeSpecDraft(context.base, args.spec)
          } catch (error) {
            throw new Error(messages.join('\n') + '\n（草稿未写成：' + messageOf(error) + '）')
          }
          throw new Error(messages.join('\n') + dumpDrafts(context, signal, draft.planText, draft.checklistText))
        }
        // base 内嵌调用方会话标识段（主会话与规划子代理同秒落盘不再撞名）。
        if (context === null) throw contextError !== null && contextError !== undefined ? contextError : new Error('save_plan: 会话缺少有效标识，无法隔离落盘事务')
        const { dir, base } = context
        const planFile = join(dir, '方案-' + base + '.md')
        const checkFile = join(dir, '验收-' + base + '.md')
        signal?.throwIfAborted()
        try {
          atomicCommit(dir, base, [
            { name: '方案-' + base + '.md', content: planText },
            { name: '验收-' + base + '.md', content: checklistText },
          ], undefined, { pathContext: context.pathContext })
        } catch (error) {
          throw new Error('save_plan: 落盘失败：' + (error instanceof Error ? error.message : String(error)))
        }
        return { paths: [planFile, checkFile] }
      },
    }
  }

  function defineSaveProbe() {
    return {
      name: 'save_probe',
       description: `写入只读探查结果，返回路径。四个数组必填；按 JSON 序列化计总量最多 ${PROBE_LIMITS.maxTotalChars} 字，字段上限见参数说明；evidence 非空生成证据报告，否则生成线索（文件名统一『线索-』前缀）。`,
      parameters: {
        type: 'object',
        properties: {
          fileMap: {
            type: 'array',
             description: `相关文件列表（最多 ${PROBE_LIMITS.maxEntries.fileMap} 项）`,
            items: {
              type: 'object',
              properties: {
          path: { type: 'string', description: `现有文件路径（相对路径按工作区解析；绝对路径须是真实存在、可读的普通文件，可在工作区外；≤${PROBE_LIMITS.maxPathLen} 字）` },
                 relation: { type: 'string', description: `文件与任务的关系（最多 ${PROBE_LIMITS.maxRelationLen} 字）` },
              },
              required: ['path', 'relation'],
              additionalProperties: false,
            },
          },
          focusAreas: {
            type: 'array',
             description: `重点区域列表（最多 ${PROBE_LIMITS.maxEntries.focusAreas} 项）`,
            items: {
              type: 'object',
              properties: {
          path: { type: 'string', description: `现有文件路径（相对路径按工作区解析；绝对路径须是真实存在、可读的普通文件，可在工作区外；≤${PROBE_LIMITS.maxPathLen} 字）` },
                 range: { type: 'string', description: `可选行号范围（最多 ${PROBE_LIMITS.maxRangeLen} 字）${RANGE_FORMAT_HINT}` },
                 note: { type: 'string', description: `重点和补查方向（最多 ${PROBE_LIMITS.maxNoteLen} 字）` },
              },
              required: ['path', 'note'],
              additionalProperties: false,
            },
          },
          exclusions: {
            type: 'array',
             description: `排除项（≤${PROBE_LIMITS.maxEntries.exclusions} 项）；scope 可为概念边界，无须对应现有路径`,
            items: {
              type: 'object',
              properties: {
                 scope: { type: 'string', description: '可选排除范围' },
                 note: { type: 'string', description: `排除原因（最多 ${PROBE_LIMITS.maxNoteLen} 字）` },
              },
              required: ['note'],
              additionalProperties: false,
            },
          },
          background: {
            type: 'array',
             description: `背景与意图列表（最多 ${PROBE_LIMITS.maxEntries.background} 项）`,
            items: {
              type: 'object',
              properties: {
                 topic: { type: 'string', description: `背景主题（最多 ${PROBE_LIMITS.maxTopicLen} 字）` },
                 detail: { type: 'string', description: `背景或用户意图（最多 ${PROBE_LIMITS.maxDetailLen} 字）` },
              },
              required: ['topic', 'detail'],
              additionalProperties: false,
            },
          },
          evidence: {
            type: 'array',
             description: `可选证据列表（最多 ${PROBE_LIMITS.maxEvidenceEntries} 项，JSON 序列化总量≤${PROBE_LIMITS.maxEvidenceTotalChars} 字）；每项 path 须存在，且至少填 line/value/text 之一；非空时正文为证据报告（『探查证据报告』＋证据节）。`,
            items: {
              type: 'object',
              properties: {
          path: { type: 'string', description: `被核实的现有文件路径（相对路径按工作区解析；绝对路径须是真实存在、可读的普通文件，可在工作区外；≤${PROBE_LIMITS.maxPathLen} 字）` },
                 line: { type: 'string', description: `可选行号（最多 ${PROBE_LIMITS.maxEvidenceLineLen} 字）；${LINE_FORMAT_HINT}` },
                 value: { type: 'string', description: `可选核实值（最多 ${PROBE_LIMITS.maxEvidenceValueLen} 字）` },
                 text: { type: 'string', description: `可选原文摘录（最多 ${PROBE_LIMITS.maxEvidenceTextLen} 字）` },
                 note: { type: 'string', description: `可选备注（最多 ${PROBE_LIMITS.maxEvidenceNoteLen} 字）` },
              },
              required: ['path'],
              additionalProperties: false,
            },
          },
           taskName: { type: 'string', description: `可选任务短名（最多 ${PROBE_LIMITS.maxTaskNameLen} 字；不要传路径）` },
        },
        required: ['fileMap', 'focusAreas', 'exclusions', 'background'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          properties: { path: { type: 'string' } },
          required: ['path'],
          additionalProperties: false,
        },
        render(args, value) {
          return renderSaveProbe(value, Array.isArray(args.evidence) && args.evidence.length > 0)
        },
      },
      timeoutMs: 30000,
      async execute(args, exec) {
        // 先仅读取 cwd 并完成全部参数/路径校验，避免非法调用消耗工件 base 序号。
        const probeCwd = cwdOf(exec)
        const { agentRef, signal } = toolExecutionOf(exec)
        // 额外工作区根本次 execute 只取一次：先供探查路径校验，再原样固化给后续落盘上下文。
        const additionalWorkspaceRoots = typeof getAdditionalWorkspaceRoots === 'function' ? await fetchAdditionalRoots(exec, signal, getAdditionalWorkspaceRoots) : []
        signal?.throwIfAborted()
        const probePathContext = probeCwd === '' ? undefined : pathContextOf(probeCwd, getPathContext, additionalWorkspaceRoots)
        const invalid = validateProbe(args, probeCwd, probePathContext)
        if (invalid !== null) throw new Error(invalid)
        const context = resolveSaveContext(args, agentRef, savePlanDir, probeCwd, () => probePathContext, additionalWorkspaceRoots)
        const { cwd, sessionTag, dir, base } = context
        if (cwd === '') throw new Error('save_probe: 会话缺少工作区路径，无法落盘')
        if (sessionTag === '') throw new Error('save_probe: 会话缺少有效标识，无法隔离落盘事务')
        const fileName = `线索-${base}.md`
        signal?.throwIfAborted()
        try {
          atomicCommit(dir, base, [{ name: fileName, content: renderProbeMarkdown(args) }], undefined, { pathContext: context.pathContext })
        } catch (error) {
          throw new Error(`save_probe: 落盘失败：${error instanceof Error ? error.message : String(error)}`)
        }
        return { path: join(dir, fileName) }
      },
    }
  }

  return { defineSavePlan, defineSaveProbe }
}
